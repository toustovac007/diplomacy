// The same section IDs are used in both languages so guide links survive a language change.
export function guideSections(markdown) {
    const parts = markdown.split(/^## ([^\r\n]+) \{#([a-z][a-z0-9-]*)\}\r?$/m);
    const sections = [];
    for (let index = 1; index < parts.length; index += 3) {
        const [title, id, body] = parts.slice(index, index + 3);
        sections.push({ id, title, body: body.trim() });
    }
    return sections;
}
