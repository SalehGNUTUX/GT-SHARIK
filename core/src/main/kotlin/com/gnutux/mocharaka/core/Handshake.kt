package com.gnutux.mocharaka.core

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.InputStream
import java.io.OutputStream

enum class DeviceType { DESKTOP, PHONE, TABLET, WEB, OTHER;
    companion object { fun of(s: String) = entries.firstOrNull { it.name == s } ?: OTHER }
}

/** What a device says about itself. [id] is the fingerprint of its identity key. */
data class DeviceInfo(val id: String, val alias: String, val type: DeviceType, val port: Int) {
    internal fun write(o: DataOutputStream) { o.writeUTF(id); o.writeUTF(alias.take(64)); o.writeUTF(type.name); o.writeShort(port) }
    companion object {
        internal fun read(i: DataInputStream) = DeviceInfo(i.readUTF(), i.readUTF().take(64), DeviceType.of(i.readUTF()), i.readUnsignedShort())
    }
}

/**
 * Result of a handshake. The channel is already encrypted. When [needsCode] is true the two devices
 * have not both remembered each other: the receiver shows [code] and the sender's user must type it.
 */
class Session internal constructor(
    val channel: SecureChannel,
    val peer: DeviceInfo,
    val peerPublic: ByteArray,
    val needsCode: Boolean,
    val code: String,
)

/**
 * The connection handshake.
 *
 * 1. sender → receiver  CLIENT_HELLO: version, identity key, device info, commitment H(ephemeral key ‖ nonce)
 * 2. receiver → sender  SERVER_HELLO: version, identity key, device info, ephemeral key, nonce, "I know you", signature
 * 3. sender → receiver  CLIENT_KEY:   ephemeral key, nonce (must match the commitment), "I know you", signature
 *
 * Both derive the keys from ECDH of the ephemeral keys and the hash of the three messages.
 * Each side proves its identity key with a signature over the transcript.
 * When the two have not both remembered each other, a 6-digit code is derived from the same secret:
 * the receiver shows it, the sender's user types it, and the sender compares. Because the sender
 * committed to its key before seeing the receiver's, someone in the middle cannot steer the two codes
 * to be equal (one chance in a million per attempt, and every attempt is seen by the user).
 */
object Handshake {
    const val VERSION = 1

    fun client(input: InputStream, output: OutputStream, me: Identity, myInfo: DeviceInfo, trust: TrustStore): Session {
        val f = PlainFrames(input, output)
        val eph = Crypto.newEcKeyPair()
        val nonceC = Crypto.randomBytes(32)
        val ch = payload {
            writeShort(VERSION)
            writeBytesField(me.publicEncoded)
            myInfo.write(this)
            write(Crypto.sha256(eph.public.encoded, nonceC))
        }
        f.write(Msg.CLIENT_HELLO, ch)

        val sh = f.read(Msg.SERVER_HELLO)
        val (serverPub, serverInfo, serverEph, serverKnowsMe, shSigned, shSig) = sh.read {
            if (readUnsignedShort() != VERSION) throw ProtocolException("version mismatch")
            val pub = readBytesField()
            val info = DeviceInfo.read(this)
            val ephS = readBytesField()
            readFully(ByteArray(32)) // nonce, covered by the transcript
            val knows = readBoolean()
            val signedLen = sh.size - available()
            val sig = readBytesField()
            ServerHelloParts(pub, info, ephS, knows, sh.copyOfRange(0, signedLen), sig)
        }
        if (Identity.fingerprint(serverPub) != serverInfo.id) throw ProtocolException("id does not match key")
        val serverKey = Crypto.publicKey(serverPub)
        if (!Crypto.verify(serverKey, Crypto.sha256("srv".toByteArray(), ch, shSigned), shSig)) throw ProtocolException("bad server signature")

        val iKnowServer = trust.isTrusted(serverInfo.id, serverPub)
        val ckBody = payload {
            writeBytesField(eph.public.encoded)
            write(nonceC)
            writeBoolean(iKnowServer)
        }
        val ckSig = Crypto.sign(me.keyPair.private, Crypto.sha256("cli".toByteArray(), ch, sh, ckBody))
        val ck = ckBody + payload { writeBytesField(ckSig) }
        f.write(Msg.CLIENT_KEY, ck)

        val shared = Crypto.ecdh(eph.private, Crypto.publicKey(serverEph))
        val th = Crypto.sha256(ch, sh, ck)
        val keys = Crypto.hkdf(shared, th, "gt-mocharaka keys v1", 64)
        val channel = SecureChannel(input, output, sendKey = keys.copyOfRange(0, 32), recvKey = keys.copyOfRange(32, 64))
        return Session(channel, serverInfo, serverPub, needsCode = !(iKnowServer && serverKnowsMe), code = code(shared, th))
    }

    /** Server side. Returns null when the client only asked for [DeviceInfo] (adding a device by its address). */
    fun server(input: InputStream, output: OutputStream, me: Identity, myInfo: DeviceInfo, trust: TrustStore): Session? {
        val f = PlainFrames(input, output)
        val din = DataInputStream(input)
        val type = din.readUnsignedByte()
        val len = din.readInt()
        if (len < 0 || len > 16 * 1024) throw ProtocolException("frame too large")
        val ch = ByteArray(len).also { din.readFully(it) }
        if (type == Msg.INFO_REQUEST) {
            f.write(Msg.INFO, payload { writeShort(VERSION); myInfo.write(this) })
            return null
        }
        if (type != Msg.CLIENT_HELLO) throw ProtocolException("unexpected message $type")
        val (clientPub, clientInfo, commit) = ch.read {
            if (readUnsignedShort() != VERSION) {
                f.write(Msg.ERROR, "version mismatch".toByteArray()); throw ProtocolException("version mismatch")
            }
            val pub = readBytesField()
            val info = DeviceInfo.read(this)
            Triple(pub, info, ByteArray(32).also { readFully(it) })
        }
        if (Identity.fingerprint(clientPub) != clientInfo.id) throw ProtocolException("id does not match key")
        val clientKey = Crypto.publicKey(clientPub)

        val eph = Crypto.newEcKeyPair()
        val iKnowClient = trust.isTrusted(clientInfo.id, clientPub)
        val shBody = payload {
            writeShort(VERSION)
            writeBytesField(me.publicEncoded)
            myInfo.write(this)
            writeBytesField(eph.public.encoded)
            write(Crypto.randomBytes(32))
            writeBoolean(iKnowClient)
        }
        val shSig = Crypto.sign(me.keyPair.private, Crypto.sha256("srv".toByteArray(), ch, shBody))
        val sh = shBody + payload { writeBytesField(shSig) }
        f.write(Msg.SERVER_HELLO, sh)

        val ck = f.read(Msg.CLIENT_KEY)
        val (clientEph, clientKnowsMe, ckBody, ckSig) = ck.read {
            val e = readBytesField()
            val nonce = ByteArray(32).also { readFully(it) }
            if (!Crypto.constantTimeEquals(Crypto.sha256(e, nonce), commit)) throw ProtocolException("commitment mismatch")
            val knows = readBoolean()
            val bodyLen = ck.size - available()
            Quad(e, knows, ck.copyOfRange(0, bodyLen), readBytesField())
        }
        if (!Crypto.verify(clientKey, Crypto.sha256("cli".toByteArray(), ch, sh, ckBody), ckSig)) throw ProtocolException("bad client signature")

        val shared = Crypto.ecdh(eph.private, Crypto.publicKey(clientEph))
        val th = Crypto.sha256(ch, sh, ck)
        val keys = Crypto.hkdf(shared, th, "gt-mocharaka keys v1", 64)
        val channel = SecureChannel(input, output, sendKey = keys.copyOfRange(32, 64), recvKey = keys.copyOfRange(0, 32))
        return Session(channel, clientInfo, clientPub, needsCode = !(iKnowClient && clientKnowsMe), code = code(shared, th))
    }

    /** Asks a device at an address who it is, without pairing. */
    fun requestInfo(input: InputStream, output: OutputStream): DeviceInfo {
        val f = PlainFrames(input, output)
        f.write(Msg.INFO_REQUEST, ByteArray(0))
        return f.read(Msg.INFO).read {
            if (readUnsignedShort() != VERSION) throw ProtocolException("version mismatch")
            DeviceInfo.read(this)
        }
    }

    private fun code(shared: ByteArray, th: ByteArray): String {
        val b = Crypto.hkdf(shared, th, "gt-mocharaka code v1", 8)
        var v = 0L
        for (x in b) v = (v shl 8) or (x.toLong() and 0xff)
        return String.format(java.util.Locale.ROOT, "%06d", (v ushr 1) % 1_000_000)
    }

    private data class ServerHelloParts(
        val pub: ByteArray, val info: DeviceInfo, val eph: ByteArray, val knows: Boolean, val signed: ByteArray, val sig: ByteArray,
    )
    private data class Quad<A, B, C, D>(val a: A, val b: B, val c: C, val d: D)
}

/** Normalises what the user typed: digits only ("123 456" → "123456"). */
fun normaliseCode(typed: String): String = typed.filter { it.isDigit() }
    .map { if (it in '٠'..'٩') '0' + (it - '٠') else if (it in '۰'..'۹') '0' + (it - '۰') else it }
    .joinToString("")
