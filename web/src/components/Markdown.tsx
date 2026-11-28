import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { splitPlaceholders } from "../lib/splitPlaceholders";
import type { View } from "./StatusBar";
import { Placeholder } from "./Thread";

type HastChild = { type: "text"; value: string } | { type: "element"; tagName: string; properties: Record<string, unknown>; children: [] };
type MdNode = { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> };

/** A placeholder as an element the renderer maps to `Placeholder`; `n` orders the sweep animation. */
const phElement = (ph: string, n: number) => ({ "data-ph": ph, "data-n": n });

/**
 * Splits text, inline code and code blocks at placeholders so each placeholder is drawn by `Placeholder`,
 * also inside bold, links' text, table cells and code. Raw HTML becomes plain text: it is never drawn as elements.
 * Runs on the parsed tree, so a placeholder is never read as a Markdown link label, and link targets are left alone.
 */
function remarkPlaceholders() {
  return (tree: MdNode) => {
    let n = 0;
    const visit = (node: MdNode) => {
      if (!node.children) return;
      const next: MdNode[] = [];
      for (const child of node.children) {
        if (child.type === "html") child.type = "text";
        if (child.type === "text" && typeof child.value === "string") {
          for (const part of splitPlaceholders(child.value)) {
            next.push(
              part.placeholder
                ? { type: "placeholder", children: [], data: { hName: "ph-value", hProperties: phElement(part.text, n++) } }
                : { type: "text", value: part.text },
            );
          }
          continue;
        }
        if ((child.type === "inlineCode" || child.type === "code") && typeof child.value === "string") {
          const hChildren: HastChild[] = splitPlaceholders(child.value).map((part) =>
            part.placeholder
              ? { type: "element", tagName: "ph-value", properties: phElement(part.text, n++), children: [] }
              : { type: "text", value: part.text },
          );
          child.data = { ...child.data, hChildren };
        }
        visit(child);
        next.push(child);
      }
      node.children = next;
    };
    visit(tree);
  };
}

const SAFE_SCHEMES = new Set(["http:", "https:", "mailto:"]);

/** Keeps only absolute http, https and mailto addresses; anything else becomes "" and is drawn as plain text. */
export function safeUrl(url: string): string {
  try {
    return SAFE_SCHEMES.has(new URL(url).protocol) ? url : "";
  } catch {
    return "";
  }
}

type Props = { masked: string; values: Record<string, string>; view: View };

/** An AI reply drawn as Markdown. Nothing in it can make the browser fetch anything: no images, no raw HTML. */
export function Markdown({ masked, values, view }: Props) {
  const components = {
    "ph-value": (props: Record<string, unknown>) => (
      <Placeholder ph={String(props["data-ph"])} n={Number(props["data-n"]) || 0} values={values} view={view} />
    ),
    img: ({ alt, src }: { alt?: string; src?: string }) => (
      <span className="md-image">
        [{alt || "image"}]{src ? ` (${src})` : ""}
      </span>
    ),
    a: ({ href, children }: { href?: string; children?: ReactNode }) =>
      href ? (
        <a href={href} target="_blank" rel="noreferrer noopener">
          {children}
        </a>
      ) : (
        <span>{children}</span>
      ),
    table: ({ children }: { children?: ReactNode }) => (
      <div className="md-table">
        <table>{children}</table>
      </div>
    ),
  } as Components;
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkPlaceholders]} urlTransform={safeUrl} components={components}>
        {masked}
      </ReactMarkdown>
    </div>
  );
}
