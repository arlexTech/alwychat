// Hover styles only where a pointer can hover (mouse, trackpad, pen).
//
// On a phone the WebView keeps the element under the last finger position "hovered": after a
// long-press opened a menu, lifting the finger left the item under it highlighted, as if
// pre-selected. Every `:hover` selector is moved into `@media (hover: hover)`, so touch screens
// never show it; `:active` (the press itself) is unchanged. Applied to component styles
// (svelte.config.js) and to app.css (vite.config.js).
import postcss from "postcss";

const QUERY = "(hover: hover)";

/** @param {import("postcss").Node} node */
const insideHoverQuery = (node) => {
  for (let p = node.parent; p; p = p.parent) {
    const at = /** @type {import("postcss").AtRule} */ (p);
    if (at.type === "atrule" && at.name === "media" && at.params.includes("hover")) return true;
  }
  return false;
};

/** @type {import("postcss").PluginCreator<void>} */
export const hoverOnly = () => ({
  postcssPlugin: "alwychat-hover-only",
  Once(root) {
    root.walkRules((rule) => {
      if (!rule.selector.includes(":hover") || insideHoverQuery(rule)) return;
      // `:not(:hover)` means the opposite: leave such rules alone.
      if (rule.selector.includes(":not(:hover")) return;
      const hovering = rule.selectors.filter((s) => s.includes(":hover"));
      const others = rule.selectors.filter((s) => !s.includes(":hover"));
      const media = postcss.atRule({ name: "media", params: QUERY });
      media.append(rule.clone({ selectors: hovering }));
      rule.after(media);
      if (others.length) rule.selectors = others;
      else rule.remove();
    });
  },
});
hoverOnly.postcss = true;

/** The same for Svelte component styles (a `style` preprocessor). */
export const hoverOnlyPreprocess = {
  name: "alwychat-hover-only",
  /** @param {{ content: string, filename?: string }} input */
  style({ content, filename }) {
    if (!content.includes(":hover")) return;
    const result = postcss([hoverOnly()]).process(content, { from: filename });
    return { code: result.css };
  },
};
