"""Python 3.11 Document Validation, Malware/Zip-Bomb Guard, Image/PDF Preprocessing & Structured Spreadsheet Parser."""

from __future__ import annotations

import base64
import csv
import hashlib
import io
import os
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from typing import Any

MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_ZIP_UNCOMPRESSED_BYTES = 80 * 1024 * 1024
MAX_ZIP_ENTRIES = 200

ALLOWED_EXTENSIONS = {
    "pdf",
    "jpg",
    "jpeg",
    "png",
    "tiff",
    "tif",
    "webp",
    "heic",
    "docx",
    "xlsx",
    "xls",
    "csv",
}


def validate_document_bytes(raw: bytes, filename: str, mime_type: str = "") -> dict[str, Any]:
    if not raw:
        return {"valid": False, "reason": "File is empty (0 bytes).", "ext": "", "sha256": ""}
    if len(raw) > MAX_FILE_BYTES:
        return {"valid": False, "reason": "File exceeds 25 MB enterprise limit.", "ext": "", "sha256": ""}

    sha256 = hashlib.sha256(raw).hexdigest()
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_EXTENSIONS:
        return {"valid": False, "reason": f'Unsupported file extension ".{ext}".', "ext": ext, "sha256": sha256}

    head_hex = raw[:12].hex().lower()
    # Reject PE, ELF, Mach-O executables
    if head_hex.startswith("4d5a") or head_hex.startswith("7f454c46") or head_hex.startswith("cafebabe"):
        return {
            "valid": False,
            "reason": "Executable binary signature detected and quarantined.",
            "ext": ext,
            "sha256": sha256,
        }

    head_text = raw[:512].decode("utf-8", errors="ignore").lower()
    for danger in ("<script", "<?php", "#!/bin/", "#!/usr/bin/", "powershell ", "cmd.exe"):
        if danger in head_text:
            return {
                "valid": False,
                "reason": "Embedded script payload detected and quarantined.",
                "ext": ext,
                "sha256": sha256,
            }

    if ext == "pdf" and not raw[:5] == b"%PDF-":
        return {"valid": False, "reason": "Corrupted or invalid PDF header.", "ext": ext, "sha256": sha256}
    if ext == "png" and not head_hex.startswith("89504e47"):
        return {"valid": False, "reason": "Invalid PNG magic bytes.", "ext": ext, "sha256": sha256}
    if ext in {"jpg", "jpeg"} and not head_hex.startswith("ffd8ff"):
        return {"valid": False, "reason": "Invalid JPEG magic bytes.", "ext": ext, "sha256": sha256}

    if ext in {"xlsx", "docx"}:
        if not head_hex.startswith("504b0304"):
            return {"valid": False, "reason": f"Invalid {ext.upper()} ZIP container header.", "ext": ext, "sha256": sha256}
        # Zip-bomb & macro check
        try:
            with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
                infos = zf.infolist()
                if len(infos) > MAX_ZIP_ENTRIES:
                    return {"valid": False, "reason": "Archive exceeds maximum safe entry count.", "ext": ext, "sha256": sha256}
                total_uncompressed = sum(info.file_size for info in infos)
                if total_uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES:
                    return {"valid": False, "reason": "Archive decompression bomb limit exceeded.", "ext": ext, "sha256": sha256}
                for info in infos:
                    if info.filename.lower().endswith(".bin") and "vbaproject" in info.filename.lower():
                        return {"valid": False, "reason": "Embedded Office VBA macro rejected by security policy.", "ext": ext, "sha256": sha256}
        except zipfile.BadZipFile:
            return {"valid": False, "reason": f"Corrupted {ext.upper()} archive.", "ext": ext, "sha256": sha256}

    return {"valid": True, "ext": ext, "sha256": sha256, "size": len(raw)}


def preprocess_media_diagnostics(raw: bytes, ext: str) -> dict[str, Any]:
    """Run Ghostscript / ImageMagick diagnostics cleanly when applicable."""
    info: dict[str, Any] = {"engine": "python-3.11-media", "preprocessed": False, "pagesDetected": 1}
    if ext == "pdf":
        # Fast heuristic page count + optional gs verification
        page_markers = raw.count(b"/Type /Page") - raw.count(b"/Type /Pages")
        info["pagesDetected"] = max(1, page_markers)
        gs_bin = shutil.which("gs")
        if gs_bin:
            with tempfile.NamedTemporaryFile(suffix=".pdf", delete=True) as tmp:
                tmp.write(raw)
                tmp.flush()
                try:
                    proc = subprocess.run(
                        [gs_bin, "-q", "-dNODISPLAY", "-dBATCH", "-c", f"({tmp.name}) (r) file runpdfbegin pdfpagecount = quit"],
                        capture_output=True,
                        text=True,
                        timeout=4,
                    )
                    if proc.returncode == 0 and proc.stdout.strip().isdigit():
                        info["pagesDetected"] = int(proc.stdout.strip())
                        info["preprocessed"] = True
                except Exception:
                    pass
    elif ext in {"jpg", "jpeg", "png", "tiff", "tif", "webp", "heic"}:
        convert_bin = shutil.which("convert")
        if convert_bin:
            with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=True) as src, tempfile.NamedTemporaryFile(suffix=".png", delete=True) as dst:
                src.write(raw)
                src.flush()
                try:
                    proc = subprocess.run(
                        [convert_bin, src.name, "-auto-orient", "-deskew", "40%", "-strip", dst.name],
                        capture_output=True,
                        timeout=5,
                    )
                    if proc.returncode == 0 and os.path.exists(dst.name) and os.path.getsize(dst.name) > 0:
                        info["preprocessed"] = True
                        with open(dst.name, "rb") as f:
                            normalized_bytes = f.read()
                        if len(normalized_bytes) <= MAX_FILE_BYTES:
                            info["normalizedImageBase64"] = base64.b64encode(normalized_bytes).decode("ascii")
                            info["normalizedMimeType"] = "image/png"
                except Exception:
                    pass
    return info


def parse_csv_with_provenance(raw: bytes) -> list[dict[str, Any]]:
    text = raw.decode("utf-8", errors="replace")
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    rows: list[dict[str, Any]] = []
    for idx, row in enumerate(reader, start=2):
        if idx > 150:
            break
        cleaned = {str(k).strip(): (v.strip() if isinstance(v, str) else v) for k, v in row.items() if k}
        rows.append({"rowNumber": idx, "cells": cleaned})
    return rows


def parse_docx_tables_and_text(raw: bytes) -> dict[str, Any]:
    """Pure Python DOCX XML extractor preserving paragraph and table provenance."""
    paragraphs: list[str] = []
    tables: list[list[list[str]]] = []
    with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
        if "word/document.xml" not in zf.namelist():
            return {"paragraphs": [], "tables": []}
        xml_bytes = zf.read("word/document.xml")
        root = ET.fromstring(xml_bytes)
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        for p in root.findall(".//w:body/w:p", ns):
            texts = [t.text for t in p.findall(".//w:t", ns) if t.text]
            joined = "".join(texts).strip()
            if joined:
                paragraphs.append(joined)
        for tbl in root.findall(".//w:body/w:tbl", ns):
            rows_data: list[list[str]] = []
            for tr in tbl.findall(".//w:tr", ns):
                cells_data: list[str] = []
                for tc in tr.findall(".//w:tc", ns):
                    c_texts = [t.text for t in tc.findall(".//w:t", ns) if t.text]
                    cells_data.append("".join(c_texts).strip())
                rows_data.append(cells_data)
            tables.append(rows_data)
    return {"paragraphs": paragraphs[:200], "tables": tables[:20]}


def validate_file_command(payload: dict[str, Any]) -> dict[str, Any]:
    b64 = str(payload.get("base64") or "")
    filename = str(payload.get("filename") or "upload.bin")
    mime_type = str(payload.get("mimeType") or "application/octet-stream")
    raw = base64.b64decode(b64) if b64 else b""
    res = validate_document_bytes(raw, filename, mime_type)
    if not res.get("valid"):
        return res
    ext = res["ext"]
    res["media"] = preprocess_media_diagnostics(raw, ext)
    if ext == "csv":
        res["csvRows"] = parse_csv_with_provenance(raw)
    elif ext == "docx":
        res["docxStructured"] = parse_docx_tables_and_text(raw)
    return res
