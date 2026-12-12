import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { guideSections } from "../src/guides/sections.js";

test("the two languages share chapter anchors and reference shipped illustrations", async () => {
    const guides = {};
    for (const language of ["cs", "en"]) {
        guides[language] = {};
        for (const kind of ["controls", "rules"]) {
            const markdown = await readFile(new URL(`../src/guides/${language}/${kind}.md`, import.meta.url), "utf8");
            const sections = guideSections(markdown);
            assert.ok(sections.length > 1);
            assert.equal(new Set(sections.map(({ id }) => id)).size, sections.length);
            assert.ok(sections.every(({ body }) => body));
            const images = [...markdown.matchAll(/!\[([^\]]+)\]\((\/guides\/[a-z-]+\.webp)\)/g)];
            assert.ok(images.length >= 3);
            for (const [, alt, path] of images) {
                assert.ok(alt.trim());
                const content = await readFile(new URL(`../public${path}`, import.meta.url));
                assert.equal(content.toString("ascii", 8, 12), "WEBP");
            }
            guides[language][kind] = sections.map(({ id }) => id);
        }
    }
    assert.deepEqual(guides.cs, guides.en);
    assert.ok(guides.cs.controls.includes("orders"));
    assert.ok(guides.cs.rules.includes("known-world") && guides.cs.rules.includes("convoy"));
});
