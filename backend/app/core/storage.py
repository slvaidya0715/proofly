import hashlib
import hmac
import time
from pathlib import Path
from typing import Protocol
from urllib.parse import quote

import boto3

from app.core.config import settings


def sign_local_storage_key(key: str, exp: int) -> str:
    msg = f"{key}:{exp}".encode("utf-8")
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def verify_local_storage_signature(key: str, exp: int, sig: str) -> bool:
    if exp < int(time.time()):
        return False
    expected = sign_local_storage_key(key, exp)
    return hmac.compare_digest(expected, sig)


class StorageProvider(Protocol):
    def put_bytes(self, key: str, data: bytes, content_type: str) -> str: ...
    def get_bytes(self, key: str) -> bytes: ...
    def generate_signed_url(self, key: str, ttl_seconds: int = 900) -> str: ...


class LocalStorageProvider:
    def __init__(self, base_dir: str) -> None:
        self.base_path = Path(base_dir).resolve()
        self.base_path.mkdir(parents=True, exist_ok=True)

    def resolve_safe_path(self, key: str) -> Path:
        clean_key = key.lstrip("/")
        target = (self.base_path / clean_key).resolve()
        if not target.is_relative_to(self.base_path):
            raise ValueError("Invalid storage key path")
        return target

    def put_bytes(self, key: str, data: bytes, content_type: str) -> str:
        target = self.resolve_safe_path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return key

    def get_bytes(self, key: str) -> bytes:
        target = self.resolve_safe_path(key)
        return target.read_bytes()

    def generate_signed_url(self, key: str, ttl_seconds: int = 900) -> str:
        exp = int(time.time()) + ttl_seconds
        sig = sign_local_storage_key(key, exp)
        encoded_key = quote(key, safe="/")
        return f"/api/v1/pod-documents/local-preview/{encoded_key}?exp={exp}&sig={sig}"


class S3StorageProvider:
    def __init__(self) -> None:
        self.bucket = settings.S3_BUCKET_NAME
        self.client = boto3.client(
            "s3",
            endpoint_url=settings.S3_ENDPOINT_URL,
            aws_access_key_id=settings.S3_ACCESS_KEY_ID,
            aws_secret_access_key=settings.S3_SECRET_ACCESS_KEY,
            region_name=settings.S3_REGION,
        )

    def put_bytes(self, key: str, data: bytes, content_type: str) -> str:
        self.client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        return key

    def get_bytes(self, key: str) -> bytes:
        obj = self.client.get_object(Bucket=self.bucket, Key=key)
        return obj["Body"].read()

    def generate_signed_url(self, key: str, ttl_seconds: int = 900) -> str:
        return self.client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": key},
            ExpiresIn=ttl_seconds,
        )


def get_storage() -> StorageProvider:
    if settings.STORAGE_BACKEND == "s3":
        return S3StorageProvider()
    return LocalStorageProvider(settings.LOCAL_STORAGE_DIR)
