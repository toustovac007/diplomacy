import asyncio
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from index import CodeIndex, MAX_FILE_BYTES


class CodeIndexTests(unittest.TestCase):
    def setUp(self):
        repository = self.enterContext(TemporaryDirectory())
        self.root = Path(repository).resolve()
        self.git("init", "--quiet")
        self.index = CodeIndex(self.root)

    def git(self, *args):
        subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True)

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def test_definitions_include_qualified_python_and_react_symbols(self):
        self.write("backend/models.py", "class Game:\n    async def finish(self):\n        pass\n")
        self.write("frontend/Game.jsx", "export function Game() {\n  const save = () => true;\n  return <section />;\n}\n")
        self.git("add", "backend/models.py", "frontend/Game.jsx")
        self.index.refresh()
        backend = self.index.files["backend/models.py"].symbols
        frontend = self.index.files["frontend/Game.jsx"].symbols
        self.assertEqual([(s.qualified_name, s.kind, s.line) for s in backend],
                         [("Game", "class", 1), ("Game.finish", "method", 2)])
        self.assertEqual([(s.qualified_name, s.kind, s.line) for s in frontend],
                         [("Game", "function", 1), ("Game.save", "function", 2)])
        self.assertEqual([path for path, _ in self.index.sources("frontend")], ["frontend/Game.jsx"])

    def test_refresh_reads_worktree_changes_but_reuses_unchanged_files(self):
        edited = self.write("edit.py", "def initial(): pass\n")
        self.write("stable.py", "def stable(): pass\n")
        self.git("add", "edit.py", "stable.py")
        self.index.refresh()
        cached = self.index.files["stable.py"]
        self.write("edit.py", "def renamed_function(): pass\n")
        self.index.refresh()
        self.assertEqual(self.index.files["edit.py"].symbols[0].name, "renamed_function")
        self.assertIs(self.index.files["stable.py"], cached)
        edited.unlink()
        self.index.refresh()
        self.assertNotIn("edit.py", self.index.files)

    def test_allowlist_ignores_untracked_settings_and_oversized_files(self):
        self.write("local.py", "def untracked(): pass\n")
        self.write(".env", "VALUE=fixture\n")
        self.write("large.json", "x" * (MAX_FILE_BYTES + 1))
        self.write("tracked.md", "Project documentation\n")
        (self.root / "binary.txt").write_bytes(b"fake\0text\x01")
        self.git("add", ".env", "large.json", "tracked.md", "binary.txt")
        self.index.refresh()
        self.assertEqual(list(self.index.files), ["tracked.md"])

    def test_reads_utf16_requirements_with_bom(self):
        source = self.root / "requirements.txt"
        source.write_bytes("Django==6.0.7\r\npsycopg==3.3.7\r\n".encode("utf-16"))
        self.git("add", "requirements.txt")
        self.index.refresh()
        self.assertEqual(self.index.files["requirements.txt"].lines, ("Django==6.0.7", "psycopg==3.3.7"))

    def test_index_does_not_follow_links_outside_repository(self):
        external = Path(self.enterContext(TemporaryDirectory())) / "outside.py"
        external.write_text("external = True", encoding="utf-8")
        try:
            (self.root / "linked.py").symlink_to(external)
        except OSError as error:
            self.skipTest(f"Symlinks unavailable: {error}")
        self.git("add", "linked.py")
        self.index.refresh()
        self.assertNotIn("linked.py", self.index.files)


class CodeIndexMCPTests(unittest.IsolatedAsyncioTestCase):
    async def test_stdio_tools_search_and_read_the_checkout(self):
        script = Path(__file__).with_name("server.py").resolve()
        parameters = StdioServerParameters(command=sys.executable, args=[str(script)])
        async with asyncio.timeout(25), stdio_client(parameters) as (receive, send):
            async with ClientSession(receive, send) as session:
                await session.initialize()
                tools = (await session.list_tools()).tools
                self.assertEqual({tool.name for tool in tools}, {
                    "find_symbol", "search_paths", "search_text", "read_source",
                })
                self.assertTrue(all(tool.annotations.readOnlyHint for tool in tools))

                result = await session.call_tool("find_symbol", {
                    "query": "find_symbol", "path_prefix": "tools/mcp_index/server.py",
                })
                match = result.structuredContent["matches"][0]
                self.assertEqual(match["name"], "find_symbol")

                result = await session.call_tool("read_source", {
                    "path": match["path"], "start_line": match["line"], "line_count": 1,
                })
                self.assertTrue(result.structuredContent["lines"][0].startswith("def find_symbol("))

                result = await session.call_tool("search_paths", {"query": "mcp_index/server.py"})
                self.assertEqual(result.structuredContent["matches"], [{"path": match["path"]}])

                result = await session.call_tool("search_text", {
                    "query": "def find_symbol(", "path_prefix": match["path"],
                })
                self.assertEqual(result.structuredContent["matches"][0]["line"], match["line"])

                result = await session.call_tool("search_text", {
                    "query": "Django==", "path_prefix": "backend/requirements.txt",
                })
                self.assertEqual(result.structuredContent["matches"][0]["path"], "backend/requirements.txt")

                result = await session.call_tool("read_source", {"path": "../AGENTS.md"})
                self.assertTrue(result.isError)


if __name__ == "__main__":
    unittest.main()
