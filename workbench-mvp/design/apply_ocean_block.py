from pathlib import Path

client = Path(r"C:\Users\dongj\Documents\MyProject\playgrand\workbench-mvp\plugin\client.js")
block = Path(r"C:\Users\dongj\Documents\MyProject\playgrand\workbench-mvp\design\workbench-ocean-block.js")
text = client.read_text(encoding="utf-8")
start_marker = "    const WB_ZH = {"
end_marker = "    /**\n     * Client plugin body:"
assert text.count(start_marker) == 1, "Workbench start marker must be unique"
assert text.count(end_marker) == 1, "Client apply marker must be unique"
start = text.index(start_marker)
end = text.index(end_marker, start)
replacement = block.read_text(encoding="utf-8").rstrip() + "\n\n"
client.write_text(text[:start] + replacement + text[end:], encoding="utf-8")
print(client)
