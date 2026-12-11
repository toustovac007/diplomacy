import ast
from codecs import BOM_UTF16_BE, BOM_UTF16_LE
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from stat import S_ISREG
import subprocess
from tempfile import TemporaryFile

from tree_sitter import Language, Node, Parser
import tree_sitter_javascript


SOURCE_EXTENSIONS = {
    ".py", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".css", ".md",
    ".html", ".json", ".yaml", ".yml", ".toml", ".conf", ".po", ".ps1", ".txt",
}
JAVASCRIPT = {".js", ".jsx", ".mjs", ".cjs"}
SKIP_PREFIXES = ("backend/apps/maps/experimental/data/", "frontend/public/maps/")
MAX_FILE_BYTES = 256 * 1024
MAX_LINE_LENGTH = 400


@dataclass(frozen=True)
class Symbol:
    name: str
    qualified_name: str
    kind: str
    line: int
    end_line: int


@dataclass(frozen=True)
class SourceFile:
    stamp: tuple[int, int, int]
    lines: tuple[str, ...]
    symbols: tuple[Symbol, ...]


def python_symbols(text: str) -> list[Symbol]:
    try:
        tree = ast.parse(text)
    except SyntaxError:
        # A file being edited still participates in text search.
        return []

    symbols = []

    def visit(node: ast.AST, scope: str = "", in_class: bool = False):
        if isinstance(node, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            in_class_body = isinstance(node, ast.ClassDef)
            kind = "class" if in_class_body else "method" if in_class else "function"
            scope = f"{scope}.{node.name}" if scope else node.name
            symbols.append(Symbol(node.name, scope, kind, node.lineno, node.end_lineno or node.lineno))
            in_class = in_class_body
        elif not scope and isinstance(node, (ast.Assign, ast.AnnAssign)):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            for target in targets:
                if isinstance(target, ast.Name):
                    symbols.append(Symbol(target.id, target.id, "variable", target.lineno,
                                          node.end_lineno or target.lineno))
        for child in ast.iter_child_nodes(node):
            visit(child, scope, in_class)

    visit(tree)
    return symbols


def javascript_symbols(parser: Parser, text: str) -> list[Symbol]:
    symbols = []

    def visit(node: Node, scope: str = ""):
        name_node = node.child_by_field_name("name")
        kind = {
            "class_declaration": "class",
            "function_declaration": "function",
            "generator_function_declaration": "function",
            "method_definition": "method",
        }.get(node.type)
        if node.type == "variable_declarator":
            value = node.child_by_field_name("value")
            if value and value.type in {"arrow_function", "function_expression", "generator_function"}:
                kind = "function"
            elif not scope:
                kind = "variable"
        if kind and name_node and name_node.type in {"identifier", "property_identifier", "private_property_identifier"}:
            name = name_node.text.decode("utf-8")
            qualified_name = f"{scope}.{name}" if scope else name
            symbols.append(Symbol(name, qualified_name, kind, name_node.start_point.row + 1, node.end_point.row + 1))
            if kind != "variable":
                scope = qualified_name
        for child in node.named_children:
            visit(child, scope)

    visit(parser.parse(text.encode("utf-8")).root_node)
    return symbols


def is_source(path: str) -> bool:
    name = PurePosixPath(path).name.casefold()
    if path.startswith(SKIP_PREFIXES) or name.startswith(".env") or name == "package-lock.json":
        return False
    return PurePosixPath(path).suffix.lower() in SOURCE_EXTENSIONS or name in {"dockerfile", ".gitignore"}


class CodeIndex:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.files: dict[str, SourceFile] = {}
        self.javascript = Parser(Language(tree_sitter_javascript.language()))

    def refresh(self):
        # Git supplies the allowlist. Read the worktree so agents see edited source
        # immediately, including files newly staged with git add.
        try:
            # Keep Git's handles separate from the MCP transport on Windows.
            with TemporaryFile() as output:
                subprocess.run(
                    ["git", "-C", str(self.root), "ls-files", "-z", "--cached"],
                    stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.DEVNULL,
                    check=True, timeout=8, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                output.seek(0)
                tracked_paths = output.read().decode("utf-8").split("\0")
        except (OSError, subprocess.SubprocessError) as error:
            raise RuntimeError("Could not list tracked files. Check that Git can read this checkout.") from error

        updated = {}
        safe_directories = {}
        for name in sorted(set(tracked_paths) - {""}):
            if not is_source(name):
                continue
            path = self.root / name
            try:
                # Resolve each directory once and reject links at the file itself.
                directory = path.parent
                if directory not in safe_directories:
                    safe_directories[directory] = (
                        directory.is_relative_to(self.root) and directory.resolve(strict=True) == directory
                    )
                if not safe_directories[directory]:
                    continue
                info = path.lstat()
                if not S_ISREG(info.st_mode) or info.st_size > MAX_FILE_BYTES:
                    continue
                stamp = (info.st_mtime_ns, info.st_ctime_ns, info.st_size)
                previous = self.files.get(name)
                if previous and previous.stamp == stamp:
                    updated[name] = previous
                    continue
                with path.open("rb") as stream:
                    data = stream.read(MAX_FILE_BYTES + 1)
                if len(data) > MAX_FILE_BYTES:
                    continue
                encoding = "utf-16" if data.startswith((BOM_UTF16_LE, BOM_UTF16_BE)) else "utf-8-sig"
                text = data.decode(encoding).replace("\r\n", "\n").replace("\r", "\n")
                if "\0" in text:
                    continue
            except (OSError, UnicodeError):
                continue

            suffix = path.suffix.lower()
            symbols = []
            if suffix == ".py":
                symbols = python_symbols(text)
            elif suffix in JAVASCRIPT:
                symbols = javascript_symbols(self.javascript, text)
            lines = text.removesuffix("\n").split("\n") if text else []
            updated[name] = SourceFile(stamp, tuple(lines), tuple(symbols))
        self.files = updated

    def sources(self, path_prefix: str):
        self.refresh()
        prefix = path_prefix.replace("\\", "/").removeprefix("./").rstrip("/")
        return ((path, source) for path, source in self.files.items()
                if not prefix or path == prefix or path.startswith(prefix + "/"))
