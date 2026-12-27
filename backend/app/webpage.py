"""Reads ONE job page the student chose and pasted. No crawling, no search, no lists of jobs."""

import asyncio
import ipaddress
import json
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import httpx
from fastapi import HTTPException

MAX_BYTES = 2 * 1024 * 1024
MAX_REDIRECTS = 4
SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "form", "iframe", "template"}
BLOCK = {"p", "div", "li", "br", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "section", "article", "ul", "ol", "table"}


class _Text(HTMLParser):
    """Visible text plus any schema.org JSON-LD blocks."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.ld: list[str] = []
        self.skip = 0
        self.in_ld = False
        self.title = ""
        self.in_title = False
        self.href = ""
        self.link_text = ""

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href = dict(attrs).get("href") or ""
            self.link_text = ""
        if tag == "dd":
            self.parts.append(": ")
        if tag == "script" and ("type", "application/ld+json") in attrs:
            self.in_ld = True
            self.ld.append("")
        elif tag in SKIP:
            self.skip += 1
        elif tag == "title":
            self.in_title = True
        if tag in BLOCK:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag == "a" and self.href.startswith("http") and "apply" in self.link_text.lower() and not self.skip:
            # Keep where the Apply button really goes: aggregators link out to the company's own page.
            self.parts.append(f" ({self.href})")
            self.href = ""
        if tag == "script" and self.in_ld:
            self.in_ld = False
        elif tag in SKIP and self.skip:
            self.skip -= 1
        elif tag == "title":
            self.in_title = False
        if tag in BLOCK:
            self.parts.append("\n")

    def handle_data(self, data):
        if self.in_ld:
            self.ld[-1] += data
        elif self.in_title:
            self.title += data
        elif not self.skip:
            self.parts.append(data)
            self.link_text += data


def _plain(html: str) -> str:
    p = _Text()
    p.feed(html or "")
    return _tidy("".join(p.parts))


def _tidy(text: str) -> str:
    lines = [" ".join(line.split()) for line in text.splitlines()]
    out: list[str] = []
    for line in lines:
        if line or (out and out[-1]):
            out.append(line)
    return "\n".join(out).strip()


def _postings(blocks: list[str]) -> list[dict]:
    found: list[dict] = []

    def walk(node):
        if isinstance(node, list):
            for n in node:
                walk(n)
        elif isinstance(node, dict):
            kind = node.get("@type")
            if kind == "JobPosting" or (isinstance(kind, list) and "JobPosting" in kind):
                found.append(node)
            for key in ("@graph", "mainEntity", "itemListElement"):
                if key in node:
                    walk(node[key])

    for raw in blocks:
        try:
            walk(json.loads(raw))
        except ValueError:
            continue
    return found


def _name(v) -> str:
    if isinstance(v, dict):
        return str(v.get("name") or "")
    if isinstance(v, list):
        return ", ".join(filter(None, (_name(x) for x in v)))
    return str(v or "")


def _place(v) -> str:
    items = v if isinstance(v, list) else [v]
    places = []
    for it in items:
        addr = it.get("address", {}) if isinstance(it, dict) else {}
        if isinstance(addr, dict):
            places.append(", ".join(filter(None, (addr.get("addressLocality"), addr.get("addressRegion"), addr.get("addressCountry") if isinstance(addr.get("addressCountry"), str) else _name(addr.get("addressCountry"))))))
    return "; ".join(filter(None, places))


def _posting_text(job: dict) -> str:
    rows = [
        ("Job title", _name(job.get("title"))),
        ("Company", _name(job.get("hiringOrganization"))),
        ("Location", _place(job.get("jobLocation"))),
        ("Employment type", _name(job.get("employmentType"))),
        ("Posted on", _name(job.get("datePosted"))),
        ("Apply by (validThrough)", _name(job.get("validThrough"))),
        ("Education", _name(job.get("educationRequirements"))),
        ("Experience", _name(job.get("experienceRequirements"))),
        ("Qualifications", _name(job.get("qualifications"))),
        ("Skills", _name(job.get("skills"))),
    ]
    head = "\n".join(f"{k}: {v}" for k, v in rows if v.strip())
    return f"{head}\n\n{_plain(str(job.get('description') or ''))}".strip()


async def _check_host(url: str) -> None:
    u = urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise HTTPException(400, "Paste a full job link that starts with https://")
    if u.port not in (None, 80, 443):
        raise HTTPException(400, "That link uses an unusual port. Paste the post's text instead.")
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(u.hostname, None, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise HTTPException(400, "Couldn't find that website. Check the link.") from exc
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global:  # never let a pasted link reach this server's own network
            raise HTTPException(400, "That link points to a private address.")


async def read_job_page(url: str) -> str:
    """Fetches the page, following a few redirects (each one re-checked), and returns readable text."""
    url = url.strip()
    headers = {"User-Agent": "Mozilla/5.0 (compatible; PendyReader/1.0; reads one page a student pasted)",
               "Accept": "text/html,application/xhtml+xml"}
    async with httpx.AsyncClient(timeout=12, follow_redirects=False, headers=headers) as client:
        for _ in range(MAX_REDIRECTS + 1):
            await _check_host(url)
            try:
                async with client.stream("GET", url) as r:
                    if r.is_redirect and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        continue
                    if r.status_code >= 400:
                        raise HTTPException(422, f"That site answered {r.status_code}. Copy the post's text and paste it instead.")
                    if "html" not in r.headers.get("content-type", "html"):
                        raise HTTPException(415, "That link isn't a web page. Upload the file instead.")
                    body = b""
                    async for chunk in r.aiter_bytes():
                        body += chunk
                        if len(body) > MAX_BYTES:
                            break
                    html = body.decode(r.encoding or "utf-8", errors="replace")
                    break
            except httpx.HTTPError as exc:
                raise HTTPException(422, "Couldn't open that link. Copy the post's text and paste it instead.") from exc
        else:
            raise HTTPException(422, "That link redirects too many times.")

    p = _Text()
    p.feed(html)
    jobs = _postings(p.ld)
    if jobs:  # Most job boards embed the full posting as JobPosting data, even when the page itself is built by JavaScript.
        text = _posting_text(jobs[0])
    else:
        text = _tidy("".join(p.parts))
        if p.title.strip():
            text = f"Page title: {' '.join(p.title.split())}\n\n{text}"
    if len(text) < 200:
        raise HTTPException(422, "That page needs a browser or a login to show the job. Copy the post's text and paste it instead.")
    return f"Job link: {url}\n\n{text}"
