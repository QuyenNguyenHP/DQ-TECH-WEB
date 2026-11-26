import hashlib
import json
import hmac
import mimetypes
import os
import re
import secrets
import shutil
import sys
import threading
import time
from base64 import b64decode
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "backend" / "config.json"
DEFAULT_CONFIG = {
    "apiPrefix": "/api/content",
    "dataFile": "backend/data/content-store.json",
    "uploadsDir": "backend/uploads",
    "uploadsUrlPrefix": "/uploads",
}
EMPTY_STORE = {"products": [], "blogs": []}
BODY_LIMIT_BYTES = int(float(os.environ.get("CONTENT_API_MAX_BODY_MB", "20")) * 1024 * 1024)
HOST = os.environ.get("CONTENT_API_HOST", "127.0.0.1")
PORT = int(os.environ.get("CONTENT_API_PORT", "8000"))
ALLOW_ORIGIN = os.environ.get("CONTENT_API_ALLOW_ORIGIN", "").strip()
AGENT_API_KEY = os.environ.get("CONTENT_API_AGENT_KEY", "").strip()
AGENT_CAN_PUBLISH = os.environ.get("CONTENT_API_AGENT_CAN_PUBLISH", "false").lower() == "true"
DECK_FILE_LIMIT_BYTES = int(float(os.environ.get("CONTENT_API_MAX_DECK_FILE_MB", "200")) * 1024 * 1024)
STORE_LOCK = threading.Lock()
DECK_LOCK = threading.Lock()

# Admin login. Set CONTENT_API_ADMIN_PASSWORD_HASH (create one with
# `python3 backend/server.py hash-password`). CONTENT_API_ADMIN_PASSWORD (plain)
# is accepted for local development. With neither set, admin login is disabled.
ADMIN_USERNAME = os.environ.get("CONTENT_API_ADMIN_USERNAME", "admin").strip() or "admin"
ADMIN_PASSWORD_HASH = os.environ.get("CONTENT_API_ADMIN_PASSWORD_HASH", "").strip()
ADMIN_PASSWORD_PLAIN = os.environ.get("CONTENT_API_ADMIN_PASSWORD", "")
SESSION_COOKIE = "dq_admin_session"
SESSION_TTL_SECONDS = int(float(os.environ.get("CONTENT_API_SESSION_HOURS", "12")) * 3600)
COOKIE_SECURE = os.environ.get("CONTENT_API_COOKIE_SECURE", "true").lower() != "false"
LOGIN_MAX_FAILURES = 5
LOGIN_WINDOW_SECONDS = 15 * 60
PBKDF2_ITERATIONS = 600_000

SESSIONS: dict = {}  # session token -> expiry timestamp (in memory; a restart logs admins out)
LOGIN_FAILURES: dict = {}  # client ip -> recent failure timestamps
AUTH_LOCK = threading.Lock()


def hash_password(password: str, iterations: int = PBKDF2_ITERATIONS) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), iterations).hex()
    return f"pbkdf2_sha256${iterations}${salt}${digest}"


def verify_admin_password(password: str) -> bool:
    if ADMIN_PASSWORD_HASH:
        try:
            algorithm, iterations, salt, expected = ADMIN_PASSWORD_HASH.split("$")
            if algorithm != "pbkdf2_sha256":
                return False
            digest = hashlib.pbkdf2_hmac(
                "sha256", password.encode("utf-8"), bytes.fromhex(salt), int(iterations)
            ).hex()
        except ValueError:
            print("CONTENT_API_ADMIN_PASSWORD_HASH is malformed; admin login disabled.", file=sys.stderr)
            return False
        return hmac.compare_digest(digest, expected)
    if ADMIN_PASSWORD_PLAIN:
        return hmac.compare_digest(password.encode("utf-8"), ADMIN_PASSWORD_PLAIN.encode("utf-8"))
    return False


def admin_login_configured() -> bool:
    return bool(ADMIN_PASSWORD_HASH or ADMIN_PASSWORD_PLAIN)


def create_session() -> str:
    token = secrets.token_urlsafe(32)
    now = time.time()
    with AUTH_LOCK:
        for expired in [t for t, exp in SESSIONS.items() if exp < now]:
            del SESSIONS[expired]
        SESSIONS[token] = now + SESSION_TTL_SECONDS
    return token


def session_valid(token: str) -> bool:
    if not token:
        return False
    with AUTH_LOCK:
        expiry = SESSIONS.get(token)
        if expiry is None:
            return False
        if expiry < time.time():
            del SESSIONS[token]
            return False
        return True


def end_session(token: str) -> None:
    with AUTH_LOCK:
        SESSIONS.pop(token, None)


def too_many_failures(ip: str) -> bool:
    cutoff = time.time() - LOGIN_WINDOW_SECONDS
    with AUTH_LOCK:
        recent = [t for t in LOGIN_FAILURES.get(ip, []) if t > cutoff]
        LOGIN_FAILURES[ip] = recent
        return len(recent) >= LOGIN_MAX_FAILURES


def record_failure(ip: str) -> None:
    with AUTH_LOCK:
        LOGIN_FAILURES.setdefault(ip, []).append(time.time())


def clear_failures(ip: str) -> None:
    with AUTH_LOCK:
        LOGIN_FAILURES.pop(ip, None)


def load_config():
    config = DEFAULT_CONFIG.copy()
    if CONFIG_PATH.exists():
        config.update(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))

    config["apiPrefix"] = config["apiPrefix"].rstrip("/")
    config["uploadsUrlPrefix"] = config["uploadsUrlPrefix"].rstrip("/")
    config["dataFile"] = ROOT_DIR / config["dataFile"]
    config["uploadsDir"] = (ROOT_DIR / config["uploadsDir"]).resolve()
    config["productUploadsDir"] = config["uploadsDir"] / "products"
    config["blogUploadsDir"] = config["uploadsDir"] / "blogs"
    config["deckUploadsDir"] = config["uploadsDir"] / "decks"
    return config


CONFIG = load_config()


def ensure_dir(path: Path):
    path.mkdir(parents=True, exist_ok=True)


def ensure_store():
    data_file = CONFIG["dataFile"]
    ensure_dir(data_file.parent)

    if not data_file.exists():
        data_file.write_text(json.dumps(EMPTY_STORE, indent=2), encoding="utf-8")
        return

    try:
        current = json.loads(data_file.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        current = None

    if not current or not isinstance(current.get("products"), list) or not isinstance(current.get("blogs"), list):
        data_file.write_text(json.dumps(EMPTY_STORE, indent=2), encoding="utf-8")


def ensure_upload_dirs():
    ensure_dir(CONFIG["uploadsDir"])
    ensure_dir(CONFIG["productUploadsDir"])
    ensure_dir(CONFIG["blogUploadsDir"])
    ensure_dir(CONFIG["deckUploadsDir"])


def read_store():
    with STORE_LOCK:
        store = json.loads(CONFIG["dataFile"].read_text(encoding="utf-8"))
    # Stores written before presentations existed have no such key.
    if not isinstance(store.get("presentations"), list):
        store["presentations"] = []
    return store


def is_published(item: dict) -> bool:
    # Existing content predates workflow states and stays visible after upgrade.
    return item.get("status", "published") == "published"


def public_store(store: dict) -> dict:
    return {
        "products": [item for item in store["products"] if is_published(item)],
        "blogs": [item for item in store["blogs"] if is_published(item)],
    }


def validate_agent_item(resource: str, payload: dict) -> None:
    required = ("id", "name", "brand", "price", "image", "specs") if resource == "products" else (
        "id", "title", "slug", "excerpt", "content", "category", "author", "date", "readTime", "image", "tags"
    )
    missing = [field for field in required if not payload.get(field)]
    if missing:
        raise ValueError(f"Missing required field(s): {', '.join(missing)}")
    if resource == "products" and not isinstance(payload.get("specs"), dict):
        raise ValueError("Product specs must be an object")
    if resource == "blogs" and not isinstance(payload.get("tags"), list):
        raise ValueError("Blog tags must be an array")


def write_store(store):
    with STORE_LOCK:
        CONFIG["dataFile"].write_text(json.dumps(store, indent=2), encoding="utf-8")


def sanitize_name(name: str) -> str:
    normalized = re.sub(r"[^a-z0-9.-]+", "-", (name or "").lower())
    normalized = re.sub(r"-+", "-", normalized).strip("-")
    return normalized or "file"


def normalize_upload_basename(name: str, fallback: str) -> str:
    sanitized = sanitize_name(name or fallback)
    known_suffixes = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg")

    # Remove one or more existing image suffixes before appending the
    # extension inferred from the uploaded MIME type.
    while True:
        lowered = sanitized.lower()
        matched_suffix = next((suffix for suffix in known_suffixes if lowered.endswith(suffix)), None)
        if not matched_suffix:
            break
        sanitized = sanitized[: -len(matched_suffix)].rstrip(".-")
        if not sanitized:
            sanitized = sanitize_name(fallback)
            break

    return sanitized or sanitize_name(fallback)


def data_url_to_bytes(data_url: str):
    match = re.match(r"^data:(.+);base64,(.+)$", data_url or "")
    if not match:
        raise ValueError("Invalid data URL")

    mime_type = match.group(1)
    base64_data = match.group(2)
    extension_map = {
        "image/png": ".png",
        "image/jpeg": ".jpg",
        "image/webp": ".webp",
        "image/gif": ".gif",
    }
    extension = extension_map.get(mime_type)
    if not extension:
        raise ValueError(f"Unsupported image type: {mime_type}")

    return b64decode(base64_data), extension


def list_image_assets(directory: Path, url_prefix: str):
    if not directory.exists():
        return []

    assets = []
    for entry in directory.iterdir():
        if not entry.is_file():
            continue
        if entry.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"}:
            continue
        assets.append(
            {
                "name": entry.name,
                "url": f"{url_prefix}/{entry.name}",
                "createdAt": int(entry.stat().st_mtime * 1000),
            }
        )

    assets.sort(key=lambda item: item["createdAt"], reverse=True)
    return assets


def resolve_asset_path(target: str, asset_url: str) -> Path:
    if not isinstance(asset_url, str) or not asset_url:
        raise ValueError("Asset URL is required")

    expected_prefix = f'{CONFIG["uploadsUrlPrefix"]}/{target}/'
    if not asset_url.startswith(expected_prefix):
        raise ValueError("Invalid asset URL")

    filename = asset_url[len(expected_prefix) :]
    if not filename or "/" in filename or "\\" in filename:
        raise ValueError("Invalid asset path")

    target_dir = CONFIG["blogUploadsDir"] if target == "blogs" else CONFIG["productUploadsDir"]
    file_path = (target_dir / filename).resolve()
    if file_path.parent != target_dir.resolve():
        raise ValueError("Invalid asset path")

    return file_path


def get_content_image_urls(resource: str, item: dict) -> set:
    urls = set()
    image = item.get("image")
    if isinstance(image, str) and image:
        urls.add(image)

    if resource == "products":
        images = item.get("images", [])
        if isinstance(images, list):
            urls.update(url for url in images if isinstance(url, str) and url)

    return urls


def get_store_image_urls(store: dict) -> set:
    urls = set()
    for resource in ("products", "blogs"):
        for item in store.get(resource, []):
            urls.update(get_content_image_urls(resource, item))
    return urls


def remove_asset_references(store: dict, asset_url: str) -> int:
    updated_items = 0

    for product in store.get("products", []):
        original_image = product.get("image")
        original_images = product.get("images", [])
        images = original_images if isinstance(original_images, list) else []
        next_images = [url for url in images if url != asset_url]
        next_image = next_images[0] if original_image == asset_url and next_images else original_image
        if original_image == asset_url and not next_images:
            next_image = ""

        if next_image != original_image or next_images != images:
            product["image"] = next_image
            product["images"] = next_images
            updated_items += 1

    for blog in store.get("blogs", []):
        if blog.get("image") == asset_url:
            blog["image"] = ""
            updated_items += 1

    return updated_items


def get_asset_target(asset_url: str):
    for target in ("products", "blogs"):
        if asset_url.startswith(f'{CONFIG["uploadsUrlPrefix"]}/{target}/'):
            return target
    return None


def delete_orphaned_assets(asset_urls: set, remaining_store: dict) -> list:
    referenced_urls = get_store_image_urls(remaining_store)
    deleted_urls = []

    for asset_url in asset_urls - referenced_urls:
        target = get_asset_target(asset_url)
        if not target:
            continue

        try:
            file_path = resolve_asset_path(target, asset_url)
        except ValueError:
            continue

        if file_path.exists() and file_path.is_file():
            file_path.unlink()
            deleted_urls.append(asset_url)

    return deleted_urls


# ---------------------------------------------------------------------------
# Presentations (uploaded decks)
#
# Each deck is a standalone site stored in uploads/decks/<slug>/ (index.html +
# its assets) and opened at /uploads/decks/<slug>/index.html. Files are uploaded
# one by one into uploads/decks/.incoming-<slug>/ and swapped into place by
# /commit, so a failed or partial upload never breaks the live deck.
# ---------------------------------------------------------------------------

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
STATIC_DECKS_DIR = ROOT_DIR / "frontend" / "public" / "decks"


def validate_deck_slug(slug: str) -> str:
    if not isinstance(slug, str) or not SLUG_RE.match(slug) or len(slug) > 80:
        raise ValueError("Slug chỉ gồm chữ thường a-z, số và dấu gạch ngang")
    return slug


def deck_dir(slug: str) -> Path:
    return CONFIG["deckUploadsDir"] / validate_deck_slug(slug)


def deck_incoming_dir(slug: str) -> Path:
    return CONFIG["deckUploadsDir"] / f".incoming-{validate_deck_slug(slug)}"


def deck_url(slug: str) -> str:
    return f'{CONFIG["uploadsUrlPrefix"]}/decks/{slug}/index.html'


def safe_deck_relative_path(base: Path, relative: str) -> Path:
    """Resolve a deck-relative path like 'assets/img/a.webp' strictly inside base."""
    if not isinstance(relative, str) or not relative or len(relative) > 300:
        raise ValueError("Invalid file path")
    if relative.startswith("/") or "\\" in relative or "\x00" in relative:
        raise ValueError("Invalid file path")
    parts = relative.split("/")
    if any(part in ("", ".", "..") or part.startswith(".") or any(ord(c) < 32 for c in part) for part in parts):
        raise ValueError(f"Invalid file path: {relative}")
    target = (base / relative).resolve()
    if base.resolve() not in target.parents:
        raise ValueError(f"Invalid file path: {relative}")
    return target


def normalize_presentation(payload: dict, existing: dict = None) -> dict:
    title = str(payload.get("title", "")).strip()
    if not title:
        raise ValueError("Missing required field: title")
    tags = payload.get("tags", [])
    if not isinstance(tags, list):
        raise ValueError("Tags must be an array")
    slug = existing["slug"] if existing else validate_deck_slug(payload.get("slug", ""))
    cover = str(payload.get("cover", "")).strip()
    # The cover is a path inside the deck (assets/hero.webp) or an absolute URL.
    if cover and not cover.startswith(("/", "http://", "https://")):
        safe_deck_relative_path(deck_dir(slug), cover)
        cover = f'{CONFIG["uploadsUrlPrefix"]}/decks/{slug}/{cover}'
    return {
        "slug": slug,
        "title": title,
        "description": str(payload.get("description", "")).strip(),
        "date": str(payload.get("date", "")).strip() or time.strftime("%Y-%m-%d"),
        "cover": cover,
        "tags": [str(t).strip() for t in tags if str(t).strip()],
        "language": str(payload.get("language", "")).strip()[:8],
        "status": "published" if payload.get("status") == "published" else "draft",
        "url": deck_url(slug),
        "createdAt": existing.get("createdAt") if existing else time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def deck_has_index(slug: str) -> bool:
    return (deck_dir(slug) / "index.html").is_file()


class ContentApiHandler(BaseHTTPRequestHandler):
    server_version = "DQTechContentAPI/1.0"

    def end_headers(self):
        if ALLOW_ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ALLOW_ORIGIN)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        self.handle_request("GET")

    def do_POST(self):
        self.handle_request("POST")

    def do_PUT(self):
        self.handle_request("PUT")

    def do_DELETE(self):
        self.handle_request("DELETE")

    def is_agent_authorized(self) -> bool:
        if not AGENT_API_KEY:
            return False
        authorization = self.headers.get("Authorization", "")
        return hmac.compare_digest(authorization, f"Bearer {AGENT_API_KEY}")

    def client_ip(self) -> str:
        ip = self.client_address[0]
        # Behind Apache the direct peer is loopback; use the forwarded client address.
        if ip in ("127.0.0.1", "::1"):
            forwarded = self.headers.get("X-Forwarded-For", "")
            if forwarded:
                return forwarded.split(",")[0].strip()
        return ip

    def session_token(self) -> str:
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except Exception:
            return ""
        morsel = cookie.get(SESSION_COOKIE)
        return morsel.value if morsel else ""

    def is_admin(self) -> bool:
        return session_valid(self.session_token())

    def require_admin(self) -> bool:
        if self.is_admin():
            return True
        self.send_json(401, {"message": "Unauthorized"})
        return False

    def session_cookie_header(self, token: str, max_age: int) -> str:
        parts = [
            f"{SESSION_COOKIE}={token}",
            f'Path={CONFIG["apiPrefix"]}',
            f"Max-Age={max_age}",
            "HttpOnly",
            "SameSite=Strict",
        ]
        if COOKIE_SECURE:
            parts.append("Secure")
        return "; ".join(parts)

    def admin_login(self):
        ip = self.client_ip()
        if not admin_login_configured():
            self.send_json(503, {"message": "Admin login is not configured on the server"})
            return
        if too_many_failures(ip):
            self.send_json(429, {"message": "Too many failed attempts. Try again later."})
            return
        payload = self.read_json_body()
        username = str(payload.get("username", ""))
        password = str(payload.get("password", ""))
        username_ok = hmac.compare_digest(username.encode("utf-8"), ADMIN_USERNAME.encode("utf-8"))
        password_ok = verify_admin_password(password)
        if not (username_ok and password_ok):
            record_failure(ip)
            self.send_json(401, {"message": "Invalid username or password"})
            return
        clear_failures(ip)
        token = create_session()
        self.send_json(
            200,
            {"ok": True},
            extra_headers={"Set-Cookie": self.session_cookie_header(token, SESSION_TTL_SECONDS)},
        )

    def admin_logout(self):
        end_session(self.session_token())
        self.send_json(200, {"ok": True}, extra_headers={"Set-Cookie": self.session_cookie_header("", 0)})

    def require_agent_authorization(self) -> bool:
        if self.is_agent_authorized():
            return True
        self.send_json(401, {"message": "Unauthorized agent request"})
        return False

    def create_agent_item(self, resource: str):
        if not self.require_agent_authorization():
            return
        payload = self.read_json_body()
        validate_agent_item(resource, payload)
        store = read_store()
        if any(item.get("id") == payload["id"] for item in store[resource]):
            raise ValueError(f"A {resource[:-1]} with this id already exists")
        if resource == "blogs" and any(item.get("slug") == payload["slug"] for item in store[resource]):
            raise ValueError("A blog with this slug already exists")
        requested_status = payload.get("status", "draft")
        payload["status"] = "published" if AGENT_CAN_PUBLISH and requested_status == "published" else "draft"
        payload["updatedAt"] = payload.get("updatedAt") or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        store[resource].append(payload)
        write_store(store)
        self.send_json(201, payload)

    def upload_agent_asset(self):
        if not self.require_agent_authorization():
            return
        payload = self.read_json_body()
        target = "blogs" if payload.get("target") == "blogs" else "products"
        target_dir = CONFIG["blogUploadsDir"] if target == "blogs" else CONFIG["productUploadsDir"]
        filename_base = normalize_upload_basename(payload.get("filename", ""), f"{target}-{self.timestamp_ms()}")
        raw_bytes, extension = data_url_to_bytes(payload.get("dataUrl", ""))
        final_name = f"{self.timestamp_ms()}-{filename_base}{extension}"
        (target_dir / final_name).write_bytes(raw_bytes)
        self.send_json(201, {"url": f'{CONFIG["uploadsUrlPrefix"]}/{target}/{final_name}'})

    def handle_request(self, method: str):
        parsed = urlparse(self.path)
        pathname = parsed.path

        try:
            if self.serve_upload(pathname):
                return

            if not pathname.startswith(CONFIG["apiPrefix"]):
                self.send_json(404, {"message": "Not found"})
                return

            if pathname == f'{CONFIG["apiPrefix"]}/health' and method == "GET":
                self.send_json(200, {"ok": True})
                return

            if pathname == f'{CONFIG["apiPrefix"]}/bootstrap' and method == "GET":
                self.send_json(200, public_store(read_store()))
                return

            if pathname == f'{CONFIG["apiPrefix"]}/admin/login' and method == "POST":
                self.admin_login()
                return

            if pathname == f'{CONFIG["apiPrefix"]}/admin/logout' and method == "POST":
                self.admin_logout()
                return

            if pathname == f'{CONFIG["apiPrefix"]}/admin/session' and method == "GET":
                self.send_json(200, {"authenticated": self.is_admin()})
                return

            if pathname == f'{CONFIG["apiPrefix"]}/agent/upload' and method == "POST":
                self.upload_agent_asset()
                return

            for resource in ("products", "blogs"):
                if pathname == f'{CONFIG["apiPrefix"]}/agent/{resource}' and method == "POST":
                    self.create_agent_item(resource)
                    return

            if pathname == f'{CONFIG["apiPrefix"]}/assets' and method == "GET":
                if not self.require_admin():
                    return
                query = parse_qs(parsed.query)
                target = "blogs" if query.get("target", ["products"])[0] == "blogs" else "products"
                target_dir = CONFIG["blogUploadsDir"] if target == "blogs" else CONFIG["productUploadsDir"]
                target_url_prefix = f'{CONFIG["uploadsUrlPrefix"]}/{target}'
                self.send_json(200, list_image_assets(target_dir, target_url_prefix))
                return

            if pathname == f'{CONFIG["apiPrefix"]}/assets' and method == "DELETE":
                if not self.require_admin():
                    return
                query = parse_qs(parsed.query)
                target = "blogs" if query.get("target", ["products"])[0] == "blogs" else "products"
                asset_url = query.get("url", [""])[0]
                file_path = resolve_asset_path(target, asset_url)

                if not file_path.exists() or not file_path.is_file():
                    self.send_json(404, {"message": "File not found"})
                    return

                store = read_store()
                references_updated = remove_asset_references(store, asset_url)
                if references_updated:
                    write_store(store)

                file_path.unlink()
                self.send_json(200, {"ok": True, "referencesUpdated": references_updated})
                return

            if pathname == f'{CONFIG["apiPrefix"]}/upload' and method == "POST":
                if not self.require_admin():
                    return
                payload = self.read_json_body()
                target = "blogs" if payload.get("target") == "blogs" else "products"
                target_dir = CONFIG["blogUploadsDir"] if target == "blogs" else CONFIG["productUploadsDir"]
                filename_base = normalize_upload_basename(
                    payload.get("filename", ""),
                    f"{target}-{self.timestamp_ms()}",
                )
                raw_bytes, extension = data_url_to_bytes(payload.get("dataUrl", ""))
                final_name = f"{self.timestamp_ms()}-{filename_base}{extension}"
                final_path = target_dir / final_name
                final_path.write_bytes(raw_bytes)
                self.send_json(201, {"url": f'{CONFIG["uploadsUrlPrefix"]}/{target}/{final_name}'})
                return

            if pathname.startswith(f'{CONFIG["apiPrefix"]}/presentations'):
                self.handle_presentations(method, pathname, parsed.query)
                return

            for resource in ("products", "blogs"):
                resource_path = f'{CONFIG["apiPrefix"]}/{resource}'
                if pathname == resource_path and method == "GET":
                    store = read_store()
                    include_drafts = parse_qs(parsed.query).get("includeDrafts", ["false"])[0].lower() == "true"
                    if include_drafts and not self.require_admin():
                        return
                    self.send_json(200, store[resource] if include_drafts else [item for item in store[resource] if is_published(item)])
                    return

                if pathname == resource_path and method == "POST":
                    if not self.require_admin():
                        return
                    payload = self.read_json_body()
                    store = read_store()
                    store[resource].append(payload)
                    write_store(store)
                    self.send_json(201, payload)
                    return

                if pathname.startswith(f"{resource_path}/") and method == "PUT":
                    if not self.require_admin():
                        return
                    resource_id = unquote(pathname[len(resource_path) + 1 :])
                    payload = self.read_json_body()
                    store = read_store()
                    index = next((i for i, item in enumerate(store[resource]) if item.get("id") == resource_id), -1)
                    if index == -1:
                        self.send_json(404, {"message": f"{resource[:-1]} not found"})
                        return
                    store[resource][index] = payload
                    write_store(store)
                    self.send_json(200, payload)
                    return

                if pathname.startswith(f"{resource_path}/") and method == "DELETE":
                    if not self.require_admin():
                        return
                    resource_id = unquote(pathname[len(resource_path) + 1 :])
                    store = read_store()
                    deleted_item = next((item for item in store[resource] if item.get("id") == resource_id), None)
                    if deleted_item is None:
                        self.send_json(404, {"message": f"{resource[:-1]} not found"})
                        return
                    next_items = [item for item in store[resource] if item.get("id") != resource_id]
                    store[resource] = next_items
                    write_store(store)
                    deleted_assets = delete_orphaned_assets(get_content_image_urls(resource, deleted_item), store)
                    self.send_json(200, {"ok": True, "deletedAssets": deleted_assets})
                    return

            self.send_json(404, {"message": "Not found"})
        except ValueError as error:
            self.send_json(400, {"message": "Bad request", "detail": str(error)})
        except Exception as error:
            self.send_json(500, {"message": "Backend error", "detail": str(error)})

    def handle_presentations(self, method: str, pathname: str, query: str):
        base = f'{CONFIG["apiPrefix"]}/presentations'
        rest = [unquote(part) for part in pathname[len(base):].strip("/").split("/") if part]

        # GET /presentations[?includeDrafts=true]
        if not rest and method == "GET":
            include_drafts = parse_qs(query).get("includeDrafts", ["false"])[0].lower() == "true"
            if include_drafts and not self.require_admin():
                return
            items = read_store()["presentations"]
            if not include_drafts:
                items = [item for item in items if is_published(item) and deck_has_index(item["slug"])]
            self.send_json(200, items)
            return

        # Everything below changes data.
        if not self.require_admin():
            return

        # POST /presentations  -> create the record (as a draft until files are committed)
        if not rest and method == "POST":
            payload = self.read_json_body()
            item = normalize_presentation(payload)
            item["status"] = "draft"
            with DECK_LOCK:
                store = read_store()
                if any(p.get("slug") == item["slug"] for p in store["presentations"]):
                    raise ValueError("Slug này đã tồn tại")
                if (STATIC_DECKS_DIR / item["slug"]).exists() or deck_dir(item["slug"]).exists():
                    raise ValueError("Slug này đã được dùng cho một bài khác")
                store["presentations"].append(item)
                write_store(store)
            self.send_json(201, item)
            return

        slug = validate_deck_slug(rest[0])
        store = read_store()
        index = next((i for i, p in enumerate(store["presentations"]) if p.get("slug") == slug), -1)
        if index == -1:
            self.send_json(404, {"message": "Presentation not found"})
            return
        existing = store["presentations"][index]

        # PUT /presentations/<slug>  -> update metadata (slug cannot change)
        if len(rest) == 1 and method == "PUT":
            item = normalize_presentation(self.read_json_body(), existing)
            if item["status"] == "published" and not deck_has_index(slug):
                raise ValueError("Bài này chưa có file HTML, chưa thể xuất bản")
            with DECK_LOCK:
                store = read_store()
                store["presentations"] = [item if p.get("slug") == slug else p for p in store["presentations"]]
                write_store(store)
            self.send_json(200, item)
            return

        # DELETE /presentations/<slug>  -> remove the record and its files
        if len(rest) == 1 and method == "DELETE":
            with DECK_LOCK:
                store = read_store()
                store["presentations"] = [p for p in store["presentations"] if p.get("slug") != slug]
                write_store(store)
                shutil.rmtree(deck_dir(slug), ignore_errors=True)
                shutil.rmtree(deck_incoming_dir(slug), ignore_errors=True)
            self.send_json(200, {"ok": True})
            return

        # PUT /presentations/<slug>/files?path=assets/a.webp  (raw bytes) -> stage one file
        if len(rest) == 2 and rest[1] == "files" and method == "PUT":
            relative = parse_qs(query).get("path", [""])[0]
            target = safe_deck_relative_path(deck_incoming_dir(slug), relative)
            ensure_dir(target.parent)
            self.write_body_to_file(target, DECK_FILE_LIMIT_BYTES)
            self.send_json(201, {"path": relative})
            return

        # DELETE /presentations/<slug>/files  -> discard staged files (start over)
        if len(rest) == 2 and rest[1] == "files" and method == "DELETE":
            shutil.rmtree(deck_incoming_dir(slug), ignore_errors=True)
            self.send_json(200, {"ok": True})
            return

        # POST /presentations/<slug>/commit  -> staged files replace the live deck
        if len(rest) == 2 and rest[1] == "commit" and method == "POST":
            incoming = deck_incoming_dir(slug)
            if not (incoming / "index.html").is_file():
                raise ValueError("Thiếu file index.html trong bản tải lên")
            live = deck_dir(slug)
            old = CONFIG["deckUploadsDir"] / f".old-{slug}-{self.timestamp_ms()}"
            with DECK_LOCK:
                if live.exists():
                    live.rename(old)
                incoming.rename(live)
            shutil.rmtree(old, ignore_errors=True)
            self.send_json(200, {"ok": True, "url": deck_url(slug)})
            return

        self.send_json(404, {"message": "Not found"})

    def write_body_to_file(self, target: Path, limit: int):
        try:
            remaining = int(self.headers.get("Content-Length", ""))
        except ValueError as error:
            raise ValueError("Content-Length is required") from error
        if remaining > limit:
            raise ValueError(f"File quá lớn. Giới hạn {limit // (1024 * 1024)} MB mỗi file")
        tmp = target.with_name(f".part-{target.name}")
        with tmp.open("wb") as handle:
            while remaining > 0:
                chunk = self.rfile.read(min(1024 * 1024, remaining))
                if not chunk:
                    break
                handle.write(chunk)
                remaining -= len(chunk)
        if remaining:
            tmp.unlink(missing_ok=True)
            raise ValueError("Upload bị gián đoạn")
        tmp.replace(target)

    def serve_upload(self, pathname: str) -> bool:
        prefix = f'{CONFIG["uploadsUrlPrefix"]}/'
        if not pathname.startswith(prefix):
            return False

        relative_path = unquote(pathname[len(prefix) :])
        file_path = (CONFIG["uploadsDir"] / relative_path).resolve()
        uploads_dir = CONFIG["uploadsDir"]

        # Hidden entries (staged .incoming-* decks, partial files) are never served.
        if uploads_dir not in file_path.parents or any(part.startswith(".") for part in relative_path.split("/")):
            self.send_json(403, {"message": "Forbidden"})
            return True

        if not file_path.exists() or not file_path.is_file():
            self.send_json(404, {"message": "File not found"})
            return True

        content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
        if content_type.startswith("text/") or content_type in ("application/javascript", "application/json"):
            content_type += "; charset=utf-8"
        size = file_path.stat().st_size
        start, end = 0, size - 1
        status = 200

        # Byte ranges let browsers seek inside deck videos.
        range_header = self.headers.get("Range", "")
        range_match = re.match(r"^bytes=(\d*)-(\d*)$", range_header.strip())
        if range_match and size > 0 and (range_match.group(1) or range_match.group(2)):
            if range_match.group(1):
                start = int(range_match.group(1))
                end = min(int(range_match.group(2)), size - 1) if range_match.group(2) else size - 1
            else:
                start = max(size - int(range_match.group(2)), 0)
            if start > end or start >= size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return True
            status = 206

        length = end - start + 1 if size else 0
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("X-Content-Type-Options", "nosniff")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if self.command == "HEAD":
            return True
        with file_path.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(1024 * 1024, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)
        return True

    def read_json_body(self):
        content_length_header = self.headers.get("Content-Length")
        if not content_length_header:
            return {}

        try:
            content_length = int(content_length_header)
        except ValueError as error:
            raise ValueError("Invalid Content-Length") from error

        if content_length > BODY_LIMIT_BYTES:
            raise ValueError(f"Payload too large. Limit is {BODY_LIMIT_BYTES // (1024 * 1024)} MB")

        raw_body = self.rfile.read(content_length)
        if not raw_body:
            return {}

        try:
            return json.loads(raw_body.decode("utf-8"))
        except json.JSONDecodeError as error:
            raise ValueError("Invalid JSON body") from error

    def send_json(self, status_code: int, payload, extra_headers=None):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        for name, value in (extra_headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, format, *args):
        print(f"[{self.log_date_time_string()}] {self.address_string()} {format % args}")

    @staticmethod
    def timestamp_ms():
        return int(time.time() * 1000)


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "hash-password":
        import getpass

        password = getpass.getpass("Mat khau admin moi: ")
        if len(password) < 12:
            print("Mat khau can it nhat 12 ky tu.", file=sys.stderr)
            sys.exit(1)
        if password != getpass.getpass("Nhap lai: "):
            print("Hai lan nhap khong khop.", file=sys.stderr)
            sys.exit(1)
        print(hash_password(password))
        return

    ensure_store()
    ensure_upload_dirs()
    server = ThreadingHTTPServer((HOST, PORT), ContentApiHandler)
    print(f"Content API listening on http://{HOST}:{PORT}")
    if not admin_login_configured():
        print("Admin login disabled: set CONTENT_API_ADMIN_PASSWORD_HASH to enable it.", file=sys.stderr)
    server.serve_forever()


if __name__ == "__main__":
    main()
