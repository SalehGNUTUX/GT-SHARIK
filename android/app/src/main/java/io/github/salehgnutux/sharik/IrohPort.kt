package io.github.salehgnutux.sharik

/**
 * Contact over the internet by key (iroh), the global edition only. The local edition is built with
 * src/local (no iroh at all: IrohProvider gives null); the global one with src/global (IrohLink).
 * Like desktop/iroh.js: it only carries bytes. The handshake, the code and the encryption stay in app/js.
 */
interface IrohPort {
    /** Turns it on (the key is kept in the app's private files); answers this device's key. */
    fun start(): String
    fun stop()
    /** This device's key, or null while off. */
    fun id(): String?
    /** There is a key kept already (start() would make one otherwise). */
    fun hasKey(): Boolean
    /** This is the file of its key. */
    fun isKey(name: String): Boolean
    /** Off, and its key is kept under another name from now on (a new one is made at the next start). */
    fun moveKey(name: String): Boolean
    /** Off, and its key is erased. */
    fun forget()
    /** The contacts' keys (the only devices let in) and until when anyone may add this device. */
    fun allow(keys: List<String>, openUntil: Long)
    /** Calls a key; answers the LanNet id of the new stream. */
    fun connect(peer: String): Int
    /** The phone changed networks: listens again on the new one, with the same key (the links of before are closed). */
    fun refresh()
    /** Something arrived on one of its links in the last ms milliseconds. */
    fun heard(ms: Long): Boolean
    /** No link over it now. */
    fun idle(): Boolean
    /** On, but with no helper to be found through and no link: contacts cannot reach this phone. */
    fun lost(): Boolean
    /** The file of the key, one per account on this device; answers whether it changed (then it is off). */
    fun useKey(name: String): Boolean
}
