# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""Shared OpenAPI declarations for the existing request and response behavior."""

from artifactdepot.api.schemas import Error


SECURITY_SCHEMES = {
    "BearerToken": {"type": "http", "scheme": "bearer", "description": "Authorization: Bearer <token>"},
    "SignedLinkId": {"type": "apiKey", "in": "query", "name": "link"},
    "SignedLinkKey": {"type": "apiKey", "in": "query", "name": "tk"},
    "LegacyExpires": {"type": "apiKey", "in": "query", "name": "expires"},
    "LegacySignature": {"type": "apiKey", "in": "query", "name": "sig"},
    "QueryToken": {"type": "apiKey", "in": "query", "name": "token",
                   "description": "查询参数令牌。与请求头同时传入时，非空查询参数优先。"},
}

TOKEN_SECURITY = {"security": [{"BearerToken": []}, {"QueryToken": []}]}
OPTIONAL_TOKEN_SECURITY = {"security": [{}, *TOKEN_SECURITY["security"]]}
DOWNLOAD_SECURITY = {"security": [
    {"SignedLinkId": [], "SignedLinkKey": []},
    {"LegacyExpires": [], "LegacySignature": []},
    *TOKEN_SECURITY["security"],
]}

ERROR_DESCRIPTIONS = {
    400: "请求参数或业务条件不符合要求",
    401: "缺少有效令牌或签名",
    403: "权限不足或超出资源范围",
    404: "资源不存在或功能未开启",
    409: "资源冲突或尚未就绪",
    413: "超过上传大小限制",
    503: "存储目录不存在或不可写",
}


def responses(model=None, *errors, **success):
    """Describe response bodies without adding runtime validation or serialization."""
    result = {status: {"model": Error, "description": ERROR_DESCRIPTIONS[status]}
              for status in errors}
    if model is not None:
        success["model"] = model
    if success:
        result[200] = success
    return result


TEXT_CONTENT = {"text/plain": {"schema": {"type": "string"}}}
_BINARY = {"schema": {"type": "string", "format": "binary"}}
_FILE_CONTENT = {"application/octet-stream": _BINARY, "*/*": _BINARY}
_DOWNLOAD_HEADERS = {
    "Content-Disposition": {"description": "附件及文件名", "schema": {"type": "string"}},
    "ETag": {"description": "文件版本标识（文件直下时）", "schema": {"type": "string"}},
    "Accept-Ranges": {"description": "文件直下时支持 bytes 范围", "schema": {"type": "string"}},
}
NOT_MODIFIED = {"description": "ETag 匹配，无响应体", "headers": {"ETag": _DOWNLOAD_HEADERS["ETag"]}}
RANGE_HEADERS = [
    {"name": "Range", "in": "header", "schema": {"type": "string"},
     "description": "字节范围，例如 bytes=0-1023。流式 ZIP 忽略此请求头。"},
    {"name": "If-Range", "in": "header", "schema": {"type": "string"},
     "description": "仅在 ETag 或 Last-Modified 匹配时返回部分文件。"},
    {"name": "If-None-Match", "in": "header", "schema": {"type": "string"},
     "description": "文件 ETag 匹配时返回 304。"},
]

FILE_DOWNLOAD_RESPONSES = {
    **responses(None, 401, 403, 404, description="文件或 ZIP 下载",
                content={**_FILE_CONTENT, "application/zip": _BINARY}, headers=_DOWNLOAD_HEADERS),
    400: {"description": "参数错误或 Range 格式非法", "model": Error, "content": TEXT_CONTENT},
    206: {"description": "部分文件内容", "content": {**_FILE_CONTENT, "application/zip": _BINARY,
                                                     "multipart/byteranges": _BINARY},
          "headers": {**_DOWNLOAD_HEADERS, "Content-Range": {
              "description": "单段响应的实际字节范围", "schema": {"type": "string"}}}},
    304: NOT_MODIFIED,
    416: {"description": "请求的字节范围超出文件大小", "content": TEXT_CONTENT,
          "headers": {"Content-Range": {"schema": {"type": "string"}}}},
}

_INITIATE_FIELDS = {
    "bucket": {"type": "string", "description": "目标 bucket。与 key 同时提供或同时省略。"},
    "key": {"type": "string", "description": "目标对象 key。与 bucket 同时提供或同时省略。"},
    "size": {"type": "integer", "minimum": 0, "description": "文件总字节数。"},
    "resume": {"type": "boolean", "default": False,
               "description": "复用会话。也接受 1、yes、on 作为 true。"},
    "upload_id": {"type": "string", "description": "resume=true 时指定要恢复的会话。"},
}
INITIATE_REQUEST = {
    **TOKEN_SECURITY,
    "parameters": [{"name": name, "in": "query", "required": False, "schema": schema}
                   for name, schema in _INITIATE_FIELDS.items()],
    "requestBody": {
        "required": False,
        "description": "可省略正文。表单和查询参数同名时，以表单值为准。",
        "content": {media_type: {"schema": {"type": "object", "properties": _INITIATE_FIELDS}}
                    for media_type in ("application/x-www-form-urlencoded", "multipart/form-data")},
    },
}
