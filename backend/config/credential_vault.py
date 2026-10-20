import base64
import hashlib
import hmac
import os
import platform
from typing import Optional

_VAULT_PREFIX = "enc:v1:"


def _derive_machine_key(salt: bytes) -> bytes:
    """Derives a deterministic 32-byte encryption key tied to the local user/machine."""
    seed = (
        os.environ.get("WRITING_STUDIO_SECRET_KEY")
        or f"{platform.node()}:{os.environ.get('USERNAME') or os.environ.get('USER') or 'local-studio'}:writing-ai-vault-v1"
    )
    return hashlib.pbkdf2_hmac("sha256", seed.encode("utf-8"), salt, 100_000, dklen=32)


def _xor_keystream(data: bytes, key: bytes, nonce: bytes) -> bytes:
    """Applies a SHA-256 counter-mode keystream for zero-dependency authenticated encryption."""
    out = bytearray(len(data))
    block_count = (len(data) + 31) // 32
    for counter in range(block_count):
        counter_bytes = counter.to_bytes(4, "little")
        stream_block = hashlib.sha256(key + nonce + counter_bytes).digest()
        start = counter * 32
        end = min(start + 32, len(data))
        for i in range(start, end):
            out[i] = data[i] ^ stream_block[i - start]
    return bytes(out)


def encrypt_api_key(plain_key: Optional[str]) -> Optional[str]:
    """Encrypts a plaintext API key for at-rest storage in SQLite."""
    if not plain_key:
        return plain_key
    if plain_key.startswith(_VAULT_PREFIX):
        return plain_key

    salt = os.urandom(16)
    nonce = os.urandom(16)
    key = _derive_machine_key(salt)
    plaintext_bytes = plain_key.encode("utf-8")
    ciphertext = _xor_keystream(plaintext_bytes, key, nonce)
    mac = hmac.new(key, salt + nonce + ciphertext, hashlib.sha256).digest()

    payload = salt + nonce + mac + ciphertext
    encoded = base64.urlsafe_b64encode(payload).decode("ascii")
    return f"{_VAULT_PREFIX}{encoded}"


def decrypt_api_key(stored_key: Optional[str]) -> Optional[str]:
    """Decrypts an encrypted API key from SQLite, with transparent fallback for legacy plaintext keys."""
    if not stored_key:
        return stored_key
    if not stored_key.startswith(_VAULT_PREFIX):
        return stored_key

    encoded = stored_key[len(_VAULT_PREFIX) :]
    try:
        payload = base64.urlsafe_b64decode(encoded.encode("ascii"))
        if len(payload) < 64:
            return stored_key
        salt = payload[:16]
        nonce = payload[16:32]
        expected_mac = payload[32:64]
        ciphertext = payload[64:]

        key = _derive_machine_key(salt)
        actual_mac = hmac.new(key, salt + nonce + ciphertext, hashlib.sha256).digest()
        if not hmac.compare_digest(expected_mac, actual_mac):
            raise ValueError("API key integrity check failed (HMAC mismatch)")

        plaintext_bytes = _xor_keystream(ciphertext, key, nonce)
        return plaintext_bytes.decode("utf-8")
    except Exception:
        return stored_key
