from app.modules.user_management.security import (
    hash_password, new_token, token_hash, verify_password,
)


def test_password_round_trip():
    stored = hash_password("رمز-طولانی-123")
    assert verify_password("رمز-طولانی-123", stored)
    assert not verify_password("wrong-password", stored)
    assert hash_password("رمز-طولانی-123") != stored  # salted


def test_malformed_hash_is_rejected():
    for bad in ("", "plain", "scrypt$x$8$1$a$b", "md5$1$1$1$a$b"):
        assert not verify_password("whatever", bad)


def test_tokens():
    a, b = new_token(), new_token()
    assert a != b and len(a) >= 40
    assert token_hash(a) != a and len(token_hash(a)) == 64
