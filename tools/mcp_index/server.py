from dataclasses import asdict
from itertools import islice
from pathlib import Path
from typing import Annotated, Iterable, TypedDict

from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations
from pydantic import Field

from index import CodeIndex, MAX_LINE_LENGTH


index = CodeIndex(Path(__file__).resolve().parents[2])
server = FastMCP(
    "Diplomacie Code Index",
    instructions="Search tracked source in Diplomacie. Start with find_symbol or search_text, then read_source.",
)
READ_ONLY = ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)
Limit = Annotated[int, Field(ge=1, le=50)]
Query = Annotated[str, Field(min_length=1, max_length=200)]
PathPrefix = Annotated[str, Field(max_length=400)]


class SearchResults(TypedDict):
    matches: list[dict[str, str | int | bool]]
    truncated: bool


class SourceExcerpt(TypedDict):
    path: str
    start_line: int
    total_lines: int
    lines: list[str]
    long_lines_truncated: bool


def bounded(matches: Iterable[dict[str, str | int | bool]], limit: int) -> SearchResults:
    page = list(islice(matches, limit + 1))
    return {"matches": page[:limit], "truncated": len(page) > limit}


@server.tool(annotations=READ_ONLY)
def search_paths(query: Query, limit: Limit = 20) -> SearchResults:
    """Find indexed files by a case-insensitive substring of their repository-relative path."""
    needle = query.casefold().replace("\\", "/")
    return bounded(({"path": path} for path, _ in index.sources("") if needle in path.casefold()), limit)


@server.tool(annotations=READ_ONLY)
def search_text(
    query: Query, path_prefix: PathPrefix = "", case_sensitive: bool = False, limit: Limit = 20,
) -> SearchResults:
    """Find a literal phrase in tracked source, configuration or docs. Returns 1-based lines and snippets."""
    if not query.strip():
        raise ValueError("Enter text to search for.")
    needle = query if case_sensitive else query.casefold()

    def matches():
        for path, source in index.sources(path_prefix):
            for number, line in enumerate(source.lines, 1):
                start = (line if case_sensitive else line.casefold()).find(needle)
                if start >= 0:
                    left = max(0, start - 60)
                    snippet = line[left:left + MAX_LINE_LENGTH]
                    yield {"path": path, "line": number, "text": snippet,
                           "snippet_truncated": left > 0 or left + len(snippet) < len(line)}

    return bounded(matches(), limit)


@server.tool(annotations=READ_ONLY)
def find_symbol(query: Query, path_prefix: PathPrefix = "", limit: Limit = 20) -> SearchResults:
    """Find declarations in Python and JavaScript/JSX. Exact names rank first. Supports qualified names."""
    needle = query.strip().casefold()
    if not needle:
        raise ValueError("Enter a symbol name.")
    matches = []
    for path, source in index.sources(path_prefix):
        for symbol in source.symbols:
            name = symbol.name.casefold()
            qualified = symbol.qualified_name.casefold()
            if needle in qualified:
                rank = 0 if needle in {name, qualified} else 1 if name.startswith(needle) else 2
                matches.append((rank, path, symbol.line, {"path": path, **asdict(symbol)}))
    matches.sort(key=lambda hit: hit[:3])
    return bounded((hit[3] for hit in matches), limit)


@server.tool(annotations=READ_ONLY)
def read_source(
    path: Annotated[str, Field(min_length=1, max_length=400)],
    start_line: Annotated[int, Field(ge=1)] = 1,
    line_count: Annotated[int, Field(ge=1, le=60)] = 40,
) -> SourceExcerpt:
    """Read a short range of lines from an indexed path returned by search_paths, search_text or find_symbol."""
    index.refresh()
    name = path.replace("\\", "/").removeprefix("./")
    source = index.files.get(name)
    if source is None:
        raise ValueError("Use a repository-relative path returned by the index.")
    lines = source.lines[start_line - 1:start_line - 1 + line_count]
    return {
        "path": name,
        "start_line": start_line,
        "total_lines": len(source.lines),
        "lines": [line[:MAX_LINE_LENGTH] for line in lines],
        "long_lines_truncated": any(len(line) > MAX_LINE_LENGTH for line in lines),
    }


if __name__ == "__main__":
    server.run(transport="stdio")
