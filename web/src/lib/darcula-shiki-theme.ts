// IntelliJ's Darcula editor colours as a Shiki (TextMate) theme; Shiki has none built in.
// Used by highlight.worker.ts for the Darcula themes (the `darcula` class, index.css).
import type { ThemeRegistration } from "shiki/core"

const theme: ThemeRegistration = {
  name: "darcula",
  type: "dark",
  colors: {
    "editor.background": "#2B2B2B",
    "editor.foreground": "#A9B7C6",
  },
  tokenColors: [
    { settings: { foreground: "#A9B7C6" } },
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: "#808080" },
    },
    {
      scope: ["comment.block.documentation", "comment.block.javadoc"],
      settings: { foreground: "#629755", fontStyle: "italic" },
    },
    {
      scope: [
        "keyword",
        "storage",
        "storage.type",
        "storage.modifier",
        "constant.language",
        "variable.language",
        "keyword.operator.new",
        "keyword.operator.expression",
        "keyword.operator.logical.python",
        "punctuation.separator",
        "punctuation.terminator",
        "constant.character.escape",
      ],
      settings: { foreground: "#CC7832" },
    },
    {
      scope: ["keyword.operator", "punctuation"],
      settings: { foreground: "#A9B7C6" },
    },
    {
      scope: ["string", "string.quoted", "string.template", "string.regexp"],
      settings: { foreground: "#6A8759" },
    },
    {
      scope: ["constant.numeric", "constant.other.color"],
      settings: { foreground: "#6897BB" },
    },
    {
      scope: ["entity.name.function", "support.function", "meta.function-call entity.name.function"],
      settings: { foreground: "#FFC66D" },
    },
    {
      scope: [
        "variable.other.property",
        "variable.other.object.property",
        "variable.other.member",
        "support.type.property-name.json",
        "meta.object-literal.key",
      ],
      settings: { foreground: "#9876AA" },
    },
    {
      scope: ["variable.other.constant", "variable.other.enummember", "constant.other"],
      settings: { foreground: "#9876AA", fontStyle: "italic" },
    },
    {
      scope: ["entity.name.type", "entity.name.class", "support.class", "support.type", "entity.other.inherited-class"],
      settings: { foreground: "#A9B7C6" },
    },
    {
      scope: ["meta.annotation", "storage.type.annotation", "punctuation.definition.annotation", "meta.decorator", "entity.name.function.decorator"],
      settings: { foreground: "#BBB529" },
    },
    {
      scope: ["entity.name.tag", "punctuation.definition.tag"],
      settings: { foreground: "#E8BF6A" },
    },
    {
      scope: ["entity.other.attribute-name"],
      settings: { foreground: "#BABABA" },
    },
    {
      scope: ["string.quoted.double.html", "string.quoted.single.html", "string.quoted.double.xml", "meta.attribute-with-value string"],
      settings: { foreground: "#A5C25C" },
    },
    {
      scope: ["support.type.property-name.css", "support.type.property-name"],
      settings: { foreground: "#BABABA" },
    },
    {
      scope: ["support.constant.property-value.css", "meta.property-value.css", "support.constant.color"],
      settings: { foreground: "#A5C25C" },
    },
    {
      scope: ["entity.name.tag.yaml", "entity.name.section", "markup.heading"],
      settings: { foreground: "#CC7832" },
    },
    {
      scope: ["markup.bold"],
      settings: { fontStyle: "bold" },
    },
    {
      scope: ["markup.italic"],
      settings: { fontStyle: "italic" },
    },
    {
      scope: ["markup.inline.raw", "markup.fenced_code"],
      settings: { foreground: "#6A8759" },
    },
    {
      scope: ["markup.underline.link", "string.other.link"],
      settings: { foreground: "#287BDE" },
    },
    {
      scope: ["markup.inserted", "meta.diff.header.to-file"],
      settings: { foreground: "#629755" },
    },
    {
      scope: ["markup.deleted", "meta.diff.header.from-file"],
      settings: { foreground: "#C75450" },
    },
    {
      scope: ["meta.diff.range", "meta.diff.header"],
      settings: { foreground: "#6897BB" },
    },
    {
      scope: ["invalid"],
      settings: { foreground: "#BC3F3C" },
    },
  ],
}

export default theme
