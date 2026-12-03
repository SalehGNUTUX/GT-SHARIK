package com.gnutux.mocharaka.core

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class ProtocolException(message: String) : IOException(message)

/** Plain length-prefixed frames, used only during the handshake. */
internal class PlainFrames(input: InputStream, output: OutputStream) {
    private val inp = DataInputStream(input)
    private val out = DataOutputStream(output)

    fun write(type: Int, payload: ByteArray) {
        out.writeByte(type)
        out.writeInt(payload.size)
        out.write(payload)
        out.flush()
    }

    fun read(expected: Int, max: Int = 16 * 1024): ByteArray {
        val type = inp.readUnsignedByte()
        val len = inp.readInt()
        if (len < 0 || len > max) throw ProtocolException("frame too large")
        val data = ByteArray(len)
        inp.readFully(data)
        if (type == Msg.ERROR) throw ProtocolException("peer error: " + String(data))
        if (type != expected) throw ProtocolException("unexpected message $type (wanted $expected)")
        return data
    }
}

/**
 * Encrypted record stream after the handshake: AES-256-GCM, one key per direction,
 * nonce = record counter, so records cannot be dropped, replayed or reordered.
 */
class SecureChannel internal constructor(
    input: InputStream,
    output: OutputStream,
    sendKey: ByteArray,
    recvKey: ByteArray,
) {
    private val inp = DataInputStream(input)
    private val out = DataOutputStream(output)
    private val sendKeySpec = SecretKeySpec(sendKey, "AES")
    private val recvKeySpec = SecretKeySpec(recvKey, "AES")
    private val enc = Cipher.getInstance("AES/GCM/NoPadding")
    private val dec = Cipher.getInstance("AES/GCM/NoPadding")
    private var sendCounter = 0L
    private var recvCounter = 0L
    private val sendLock = Any()

    private fun nonce(counter: Long) = ByteArray(12).also {
        for (i in 0 until 8) it[4 + i] = (counter ushr (56 - 8 * i)).toByte()
    }

    /** Sends one record: [type][payload]. */
    fun send(type: Int, payload: ByteArray = ByteArray(0), offset: Int = 0, length: Int = payload.size) = synchronized(sendLock) {
        enc.init(Cipher.ENCRYPT_MODE, sendKeySpec, GCMParameterSpec(128, nonce(sendCounter++)))
        enc.update(byteArrayOf(type.toByte()))
        val sealed = enc.doFinal(payload, offset, length)
        out.writeInt(sealed.size)
        out.write(sealed)
        out.flush()
    }

    /** Reads one record; throws [EOFException] when the peer closed the connection. */
    fun receive(): Record {
        val len = inp.readInt()
        if (len < 17 || len > MAX_RECORD + 17 + 16) throw ProtocolException("bad record size")
        val sealed = ByteArray(len)
        inp.readFully(sealed)
        dec.init(Cipher.DECRYPT_MODE, recvKeySpec, GCMParameterSpec(128, nonce(recvCounter++)))
        val plain = try {
            dec.doFinal(sealed)
        } catch (e: Exception) {
            throw ProtocolException("record failed authentication")
        }
        val type = plain[0].toInt() and 0xff
        if (type == Msg.ERROR) throw ProtocolException("peer error: " + String(plain, 1, plain.size - 1))
        return Record(type, plain.copyOfRange(1, plain.size))
    }

    class Record(val type: Int, val data: ByteArray)

    companion object {
        const val MAX_RECORD = 256 * 1024
    }
}

/** Message types. */
object Msg {
    // handshake (plain)
    const val CLIENT_HELLO = 1
    const val SERVER_HELLO = 2
    const val CLIENT_KEY = 3
    const val INFO_REQUEST = 4
    const val INFO = 5
    const val ERROR = 0x7f

    // after the handshake (encrypted)
    const val CONFIRM = 10      // sender typed the right code; payload: remember (1 byte)
    const val PAIRED = 11       // receiver accepted the pairing
    const val CODE_SHOWN = 12   // receiver is showing the code (or ERROR "busy" if it refuses to pair now)
    const val OFFER = 20        // list of files
    const val ACCEPT = 21
    const val DECLINE = 22
    const val FILE_DATA = 23
    const val FILE_END = 24
    const val DONE = 25
    const val CANCEL = 26
    const val TEXT = 27         // a short text message instead of files
}

/** Tiny builder/reader for message payloads (no JSON library needed on either platform). */
internal fun payload(block: DataOutputStream.() -> Unit): ByteArray =
    ByteArrayOutputStream().also { DataOutputStream(it).block() }.toByteArray()

internal fun <T> ByteArray.read(block: DataInputStream.() -> T): T = DataInputStream(ByteArrayInputStream(this)).block()

internal fun DataOutputStream.writeBytesField(b: ByteArray) { writeShort(b.size); write(b) }
internal fun DataInputStream.readBytesField(max: Int = 4096): ByteArray {
    val n = readUnsignedShort()
    if (n > max) throw ProtocolException("field too large")
    return ByteArray(n).also { readFully(it) }
}
