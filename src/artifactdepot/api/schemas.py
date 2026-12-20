# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""Response schemas for OpenAPI. Route handlers still return their existing payloads."""

from typing import Generic, Literal, TypeVar

from pydantic import BaseModel
from typing_extensions import NotRequired, TypedDict

T = TypeVar("T")


class Success(BaseModel):
    code: Literal[0]
    message: Literal["success"]


class Result(Success, Generic[T]):
    data: T


class Error(BaseModel):
    detail: str


class ObjectKey(TypedDict):
    bucket: str
    key: str


class ObjectWritten(ObjectKey):
    size: int
    sha256: str


class ObjectInfo(ObjectKey):
    exists: Literal[True]
    is_dir: bool
    size: int
    mtime: str
    sha256: NotRequired[str]


class ObjectItem(TypedDict):
    name: str
    key: str
    is_dir: bool
    size: int
    mtime: str
    sha256: NotRequired[str]
    source_url: NotRequired[str]
    note: NotRequired[str]
    uploader: NotRequired[str]


class ObjectPage(TypedDict):
    bucket: str
    prefix: str
    items: list[ObjectItem]
    total: int
    offset: int
    limit: int
    truncated: bool


class ObjectDeleted(TypedDict):
    deleted: str


class ObjectRenamed(TypedDict):
    bucket: str
    from_key: str
    to_key: str
    moved_objects: int


class BulkDeleteError(TypedDict):
    key: str
    error: str


class BulkDeleted(TypedDict):
    bucket: str
    prefix: str
    mode: Literal["files", "all"]
    dry_run: bool
    files: int
    dirs: int
    bytes: int
    errors: list[BulkDeleteError]
    elapsed_ms: int


class DownloadSettings(TypedDict):
    chunk_size: int
    chunk_concurrency: int
    request_timeout_seconds: int


class UploadSettings(DownloadSettings):
    file_concurrency: int
    max_chunk_size: int
    max_chunks: int
    max_session_gb: int
    max_upload_mb: int


class UploadSession(UploadSettings):
    upload_id: str
    resumed: bool
    uploaded: list[int]
    received_bytes: int
    total_chunks: int
    size: int
    staging: str


class ChunkWritten(TypedDict):
    upload_id: str
    index: int
    size: int


class UploadAborted(TypedDict):
    aborted: str
    existed: bool


class PackageSettings(TypedDict):
    enabled: bool
    allow_directory: bool
    max_items: int
    max_total_mb: int
    max_concurrent_jobs: int
    zip_compression: str
    cleanup_interval_seconds: int
    cleanup_grace_seconds: int
    delete_on_revoke: bool


class SignedLinkSettings(TypedDict):
    count_min: int
    count_max: int
    expire_min_seconds: int
    expire_max_seconds: int
    package: PackageSettings


class PackageProgress(TypedDict):
    link_id: str
    state: str
    phase: str
    percent: float
    files_total: int
    files_done: int
    bytes_total: int
    bytes_done: int
    error: str
    bucket: NotRequired[str]
    key: NotRequired[str]
    artifact: dict
    ready_artifact: dict
    started_at: NotRequired[float]
    ready_at: NotRequired[float]
    elapsed_ms: NotRequired[int]


class SignedLink(TypedDict):
    id: str
    kind: Literal["file", "dir"]
    mode: Literal["count", "time", "permanent"]
    max_uses: int | None
    remaining: int | None
    expires: int | None
    url: str


class SignedLinkCreated(SignedLink):
    package: NotRequired[PackageProgress]


class SignedLinkRecord(SignedLink, ObjectKey):
    created_at: str
    created_by: str
    revoked: bool
    package_state: str


class Permission(TypedDict):
    key: str
    group: str
    label: str
    method: str
    path: str
    write: bool


class Role(TypedDict):
    key: str
    label: str
    scopes: list[str]


class UISettings(TypedDict):
    file_page_size: int
    audit_page_size: int


class TokenSettings(TypedDict):
    min_length: int
    max_length: int


class Permissions(TypedDict):
    version: str
    permissions: list[Permission]
    public: list[Permission]
    roles: list[Role]
    default_role: str
    require_read_token: bool
    upload: UploadSettings
    download: DownloadSettings
    ui: UISettings
    token: TokenSettings
    package: PackageSettings


class TokenPermissions(TypedDict):
    role: str
    scopes: list[str]
    allow_buckets: list[str]
    allow_prefixes: dict[str, list[str]]
    expires_at: str
    description: str


class AuthCheck(TokenPermissions):
    valid: bool
    actor: str
    is_admin: bool
    enabled: NotRequired[bool]
    expired: NotRequired[bool]


class Health(TypedDict):
    status: Literal["ok"]
    depot_dir: str
    exists: bool


class Liveness(TypedDict):
    status: Literal["alive"]


class Readiness(TypedDict):
    status: Literal["ready"]
    depot_dir: str


class ReloadedConfig(TypedDict):
    ok: Literal[True]
    error: str
    changed: list[str]
    needs_restart: list[str]
    warnings: list[str]


class BucketCreated(TypedDict):
    bucket: str
    created: bool


class TokenRecord(TokenPermissions):
    user: str
    token: str
    enabled: bool
    created_by: NotRequired[str]
    created_at: NotRequired[str]
    last_used_at: NotRequired[str]
    expired: NotRequired[bool]
    is_env_admin: NotRequired[bool]
    record_id: NotRequired[str]


class TokenList(TypedDict):
    code: Literal[0]
    message: Literal["success"]
    data: dict[str, TokenRecord]
    grantable_scopes: NotRequired[list[str]]


class TokenDeleted(TypedDict):
    removed: str
    user: str


class AuditEvent(TypedDict):
    time: str
    action: str
    actor: str
    bucket: str
    key: str
    ip: str
    public_ip: str
    size: int
    sha256: str


class Document(TypedDict):
    name: str
    title: str
    available: bool


class DocumentContent(TypedDict):
    name: str
    title: str
    content: str
