"""Extract text for the assistant from explicitly selected PDF and Excel files."""

import csv
from io import BytesIO, StringIO
import posixpath
import re
from xml.etree import ElementTree
from zipfile import BadZipFile, LargeZipFile, ZIP_DEFLATED, ZIP_STORED, ZipFile
from zlib import error as DeflateError

from openai_responses import OpenAIError


MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024
MAX_EXTRACTED_CHARS = 120_000
MAX_PDF_PAGES = 40
MAX_PDF_STREAM_BYTES = 16 * 1024 * 1024
MAX_WORKBOOK_MEMBERS = 2048
MAX_WORKBOOK_BYTES = 32 * 1024 * 1024
MAX_XML_BYTES = 8 * 1024 * 1024
MAX_ROWS = 1000
MAX_COLUMNS = 64
CELL_REFERENCE = re.compile(r"([A-Z]{1,3})[1-9][0-9]{0,6}")
PDF_CONTROL_CHARACTERS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]")


def extract_attachment(kind, data):
    """Return a text extension and extracted content, both as strings."""
    if not isinstance(kind, str) or not isinstance(data, bytes) or not data:
        raise OpenAIError("assistant_invalid_file", 400)
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise OpenAIError("assistant_file_too_large", 413)
    extension = kind.lower().lstrip(".")
    if extension == "pdf":
        return ".txt", _pdf_text(data)
    if extension == "xlsx":
        return ".csv", _spreadsheet_text(data)
    raise OpenAIError("assistant_invalid_file", 400)


def _pdf_text(data):
    if not data.startswith(b"%PDF-"):
        raise OpenAIError("assistant_invalid_file", 400)
    try:
        from pypdf import PdfReader, filters
        from pypdf.errors import LimitReachedError, PyPdfError
    except ImportError as error:
        raise OpenAIError("assistant_file_format_unavailable", 503) from error

    # Text extraction needs no external image decoder. Keep stream processing bounded.
    filters.JBIG2DEC_BINARY = None
    filters.MAX_DECLARED_STREAM_LENGTH = MAX_PDF_STREAM_BYTES
    filters.MAX_ARRAY_BASED_STREAM_OUTPUT_LENGTH = MAX_PDF_STREAM_BYTES
    filters.LZW_MAX_OUTPUT_LENGTH = MAX_PDF_STREAM_BYTES
    filters.RUN_LENGTH_MAX_OUTPUT_LENGTH = MAX_PDF_STREAM_BYTES
    filters.ZLIB_MAX_OUTPUT_LENGTH = MAX_PDF_STREAM_BYTES
    filters.FLATE_MAX_BUFFER_SIZE = MAX_PDF_STREAM_BYTES

    parts = []
    length = 0
    try:
        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted:
            raise OpenAIError("assistant_file_encrypted", 422)
        if len(reader.pages) > MAX_PDF_PAGES:
            raise OpenAIError("assistant_file_too_large", 413)
        for number, page in enumerate(reader.pages, 1):
            text = PDF_CONTROL_CHARACTERS.sub("", page.extract_text()).strip()
            if text:
                parts.append(f"[Page {number}]\n{text}")
                length += len(parts[-1]) + (2 if len(parts) > 1 else 0)
                if length > MAX_EXTRACTED_CHARS:
                    raise OpenAIError("assistant_file_too_large", 413)
    except (LimitReachedError, OverflowError, RecursionError, MemoryError) as error:
        raise OpenAIError("assistant_file_too_large", 413) from error
    except (PyPdfError, OSError, ValueError, TypeError, KeyError, IndexError, AttributeError, NotImplementedError) as error:
        raise OpenAIError("assistant_invalid_file", 400) from error
    if not parts:
        raise OpenAIError("assistant_file_no_text", 422)
    return "\n\n".join(parts)


def _spreadsheet_text(data):
    try:
        with ZipFile(BytesIO(data)) as workbook:
            members = workbook.infolist()
            if len(members) > MAX_WORKBOOK_MEMBERS or sum(member.file_size for member in members) > MAX_WORKBOOK_BYTES:
                raise OpenAIError("assistant_file_too_large", 413)
            if any(member.flag_bits & 1 for member in members):
                raise OpenAIError("assistant_file_encrypted", 422)
            if len({member.filename for member in members}) != len(members):
                raise OpenAIError("assistant_invalid_file", 400)
            worksheet = _first_visible_worksheet(workbook)
            shared_strings = []
            if "xl/sharedStrings.xml" in workbook.namelist():
                shared_strings = [
                    _rich_text(item) for item in _xml_sheet(workbook, "xl/sharedStrings.xml").findall("{*}si")
                ]
            sheet = _xml_sheet(workbook, worksheet)
            return _csv_text(sheet, shared_strings)
    except (BadZipFile, LargeZipFile, DeflateError, ElementTree.ParseError, OSError, ValueError, KeyError, NotImplementedError) as error:
        raise OpenAIError("assistant_invalid_file", 400) from error


def _xml_sheet(workbook, path):
    member = workbook.getinfo(path)
    if member.file_size > MAX_XML_BYTES:
        raise OpenAIError("assistant_file_too_large", 413)
    if member.compress_type not in (ZIP_STORED, ZIP_DEFLATED):
        raise OpenAIError("assistant_invalid_file", 400)
    with workbook.open(member) as source:
        payload = source.read(MAX_XML_BYTES + 1)
    if len(payload) > MAX_XML_BYTES:
        raise OpenAIError("assistant_file_too_large", 413)
    encoding = "utf-16" if payload.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    xml = payload.decode(encoding)
    if "\x00" in xml or "<!DOCTYPE" in xml or "<!ENTITY" in xml:
        raise OpenAIError("assistant_invalid_file", 400)
    return ElementTree.fromstring(xml)


def _first_visible_worksheet(workbook):
    sheets = _xml_sheet(workbook, "xl/workbook.xml").findall("{*}sheets/{*}sheet")
    relationships = _xml_sheet(workbook, "xl/_rels/workbook.xml.rels")
    worksheets = {
        relation.get("Id"): relation.get("Target", "")
        for relation in relationships
        if relation.get("Type", "").endswith("/worksheet") and relation.get("TargetMode", "Internal") == "Internal"
    }
    for sheet in sheets:
        if sheet.get("state", "visible") != "visible":
            continue
        relationship_id = next((value for key, value in sheet.attrib.items() if key.endswith("}id")), None)
        target = worksheets.get(relationship_id)
        if target:
            path = posixpath.normpath(target.removeprefix("/") if target.startswith("/") else f"xl/{target}")
            if not path.startswith("xl/"):
                raise OpenAIError("assistant_invalid_file", 400)
            return path
    raise OpenAIError("assistant_file_no_text", 422)


def _rich_text(element):
    if element is None:
        return ""
    parts = element.findall("{*}t") + element.findall("{*}r/{*}t")
    return "".join(part.text or "" for part in parts)


def _cell_text(cell, shared_strings):
    kind = cell.get("t")
    if kind == "inlineStr":
        return _rich_text(cell.find("{*}is"))
    value = cell.findtext("{*}v", "")
    if kind == "s" and value:
        if not value.isascii() or not value.isdigit() or len(value) > 7 or int(value) >= len(shared_strings):
            raise OpenAIError("assistant_invalid_file", 400)
        return shared_strings[int(value)]
    if kind == "b" and value in ("0", "1"):
        return "TRUE" if value == "1" else "FALSE"
    return value


def _cell_column(reference, next_column):
    if reference is None:
        return next_column
    match = CELL_REFERENCE.fullmatch(reference)
    if not match:
        raise OpenAIError("assistant_invalid_file", 400)
    column = 0
    for letter in match.group(1):
        column = column * 26 + ord(letter) - ord("A") + 1
    return column - 1


def _csv_text(sheet, shared_strings):
    output = StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    rows = 0
    for row in sheet.iterfind("{*}sheetData/{*}row"):
        values = []
        next_column = 0
        for cell in row.iterfind("{*}c"):
            column = _cell_column(cell.get("r"), next_column)
            next_column = column + 1
            value = _cell_text(cell, shared_strings)
            if value:
                if column >= MAX_COLUMNS or len(value) > MAX_EXTRACTED_CHARS:
                    raise OpenAIError("assistant_file_too_large", 413)
                values.extend([""] * (column + 1 - len(values)))
                values[column] = value
        if values:
            writer.writerow(values)
            rows += 1
            if rows > MAX_ROWS or output.tell() > MAX_EXTRACTED_CHARS:
                raise OpenAIError("assistant_file_too_large", 413)
    if not rows:
        raise OpenAIError("assistant_file_no_text", 422)
    return output.getvalue()
