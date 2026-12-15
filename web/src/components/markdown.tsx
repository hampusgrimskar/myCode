import { memo, type ComponentProps, type JSX } from "react"
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown"
import remarkGfm from "remark-gfm"

import { HighlightedCode } from "@/components/highlighted-code"
import { LocalImage, ReplyImages } from "@/components/image-thumb"
import { isLocalPath } from "@/lib/image-paths"
import { HtmlBlock, MermaidBlock } from "@/components/rich-blocks"
import { cn } from "@/lib/utils"

/** A Markdown element with our classes; drops react-markdown's `node` (not a DOM attribute). */
function styled<Tag extends keyof JSX.IntrinsicElements>(
  Tag: Tag,
  base: string,
  extra?: Partial<ComponentProps<Tag>>
) {
  return function MarkdownElement({
    node,
    className,
    ...props
  }: ComponentProps<Tag> & ExtraProps) {
    void node
    const Element = Tag as React.ElementType
    return <Element className={cn(base, className)} {...extra} {...props} />
  }
}

type HastNode = NonNullable<ExtraProps["node"]>["children"][number]

/** The text of a hast node (the source of a code block). */
function textOf(node: HastNode): string {
  if (node.type === "text") return node.value
  return "children" in node ? node.children.map(textOf).join("") : ""
}

/** "mermaid" for ```mermaid, etc.; null if the <pre> is not a fenced block with a language. */
function fenceLanguage(node: ExtraProps["node"]) {
  const code = node?.children[0]
  if (code?.type !== "element" || code.tagName !== "code") return null
  const classes = code.properties.className
  const language = Array.isArray(classes)
    ? classes.map(String).find((c) => c.startsWith("language-"))
    : undefined
  return language ? { language: language.slice("language-".length), source: textOf(code) } : null
}

const CodeBlock = styled(
  "pre",
  "overflow-x-auto rounded-lg bg-muted p-3 font-mono text-(length:--code-size) leading-relaxed [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-(length:--code-size)"
)

/** ```mermaid and ```html blocks are rendered (see rich-blocks.tsx); others stay code. */
function Pre(props: ComponentProps<"pre"> & ExtraProps) {
  const fence = fenceLanguage(props.node)
  // The fence ends with a newline that is not part of the source.
  const source = fence?.source.replace(/\n$/, "") ?? ""
  if (fence?.language === "mermaid") return <MermaidBlock code={source} />
  if (fence?.language === "html") return <HtmlBlock code={source} />
  // Other fenced blocks with a language are coloured (Shiki, loaded when first needed).
  if (fence) {
    return (
      <CodeBlock {...props}>
        <HighlightedCode code={source} language={fence.language} />
      </CodeBlock>
    )
  }
  return <CodeBlock {...props} />
}

// Element styles for agent replies. react-markdown renders no raw HTML and drops unsafe URLs
// (e.g. javascript:), so agent text cannot inject markup; ```html blocks are shown in a
// sandboxed iframe instead (HtmlBlock).
const components: Components = {
  p: styled("p", "leading-relaxed"),
  h1: styled("h1", "text-lg font-semibold"),
  h2: styled("h2", "text-base font-semibold"),
  h3: styled("h3", "font-semibold"),
  h4: styled("h4", "font-medium"),
  ul: styled("ul", "list-disc space-y-1 pl-5"),
  ol: styled("ol", "list-decimal space-y-1 pl-5"),
  li: styled("li", "leading-relaxed"),
  blockquote: styled("blockquote", "border-l-2 pl-3 text-muted-foreground"),
  hr: styled("hr", "border-border"),
  // External links open outside the app (Electron routes them to the default browser).
  a: styled("a", "underline underline-offset-2 hover:text-muted-foreground", {
    target: "_blank",
    rel: "noopener noreferrer",
  }),
  // Inline code; code inside <pre> is restyled by the pre rule.
  code: styled("code", "rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"),
  pre: Pre,
  // ![alt](path): an image file on this computer is loaded through the server.
  img: function MarkdownImage({ node, src, alt, ...props }: ComponentProps<"img"> & ExtraProps) {
    void node
    if (typeof src === "string" && src && isLocalPath(src)) return <LocalImage path={src} alt={alt} />
    return <img src={src} alt={alt} className="max-h-96 max-w-full rounded-md border" {...props} />
  },
  table: styled("table", "w-full border-collapse text-left"),
  th: styled("th", "border px-2 py-1 font-medium"),
  td: styled("td", "border px-2 py-1 align-top"),
}

/**
 * Renders an agent reply (Markdown, GitHub flavor: tables, task lists, strikethrough). With
 * `images`, the image files it names are shown below it.
 */
export const Markdown = memo(function Markdown({ text, images }: { text: string; images?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 break-words [&_.task-list-item_input]:mr-1.5 [&_.task-list-item_input]:align-middle [&_table]:block [&_table]:overflow-x-auto [&_ul.contains-task-list]:list-none [&_ul.contains-task-list]:pl-0">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
      {images && <ReplyImages text={text} />}
    </div>
  )
})
