/**
 * The press lock's TSX half (docs/DESIGN.md「按键」). Spread into UI_STYLE_SELECTORS in
 * eslint.config.mjs, so every block that repeats `no-restricted-syntax` (flat config replaces the
 * whole rule per block) carries it. Community rule, no custom checker. The key list is the one
 * Stylelint reads (components/pressKeys.mjs).
 *
 * Written forms the lock relies on (DESIGN.md「按键」): `data-press` is a literal attribute on the
 * element (not inside a spread), `pressFeedback="face"` is a string literal.
 */
import { PRESS_KEYS } from './pressKeys.mjs';

const KEY_CLASS = `/(^|\\s)(${PRESS_KEYS.join('|')})(\\s|$)/`;
/** A className whose string literal (also inside a conditional or template) names a key class. */
const HAS_KEY_CLASS = `:has(JSXAttribute[name.name='className'] Literal[value=${KEY_CLASS}])`;
const HAS_KEY_CLASS_TEMPLATE = `:has(JSXAttribute[name.name='className'] TemplateElement[value.raw=${KEY_CLASS}])`;
const KEY_FACE = `JSXOpeningElement:matches(${HAS_KEY_CLASS}, ${HAS_KEY_CLASS_TEMPLATE})`;
const NOT_KEY_FACE = `JSXOpeningElement:not(${HAS_KEY_CLASS}, ${HAS_KEY_CLASS_TEMPLATE})`;
// esquery's :has takes one relative step (`:has(> X)`) or a plain descendant selector; an opening
// element's descendants are its name and attributes only, so the plain form stays on this element.
// Native and router keys by name; Ark parts that render a key (ArkTabs.Trigger, SegmentGroup.Item) by
// their member name, since `name.name` is undefined on a JSXMemberExpression.
const INTERACTIVE = `:matches([name.name=/^(button|a|Link|NavLink|summary|label)$/], [name.property.name=/^(Trigger|Item)$/])`;
const FACE_ATTR = "JSXAttribute[name.name='pressFeedback'][value.value='face']";
const FACE_PRESSABLE = `JSXElement:has(> JSXOpeningElement[name.name='Pressable']:has(${FACE_ATTR}))`;
const PLAIN_PRESSABLE = `JSXElement:has(> JSXOpeningElement[name.name='Pressable']:not(:has(${FACE_ATTR})))`;
/** A Pressable's direct child element: written in place, or behind `cond && …` / `cond ? … : …`. */
const childOf = (parent, opening) => [
  `${parent} > JSXElement > ${opening}`,
  `${parent} > JSXExpressionContainer > LogicalExpression > JSXElement > ${opening}`,
  `${parent} > JSXExpressionContainer > ConditionalExpression > JSXElement > ${opening}`,
];

const FACE_MESSAGE =
  "A Pressable around a key face is pressFeedback='face' (the face reads the press).";
const FACE_CHILD_MESSAGE =
  "A pressFeedback='face' Pressable wraps a key face: its child's class is in components/pressKeys.mjs (else the press draws nothing).";

export const PRESS_SELECTORS = [
  {
    selector: `JSXOpeningElement${INTERACTIVE}:matches(${HAS_KEY_CLASS}, ${HAS_KEY_CLASS_TEMPLATE}):not(:has(> JSXAttribute[name.name='data-press']))`,
    message:
      'An interactive element with a key class carries data-press (press.css draws its press); see docs/DESIGN.md「按键」.',
  },
  ...childOf(PLAIN_PRESSABLE, KEY_FACE).map((selector) => ({ selector, message: FACE_MESSAGE })),
  ...childOf(FACE_PRESSABLE, NOT_KEY_FACE).map((selector) => ({
    selector,
    message: FACE_CHILD_MESSAGE,
  })),
  {
    selector:
      "JSXAttribute[name.name='style'] > JSXExpressionContainer > ObjectExpression > Property[key.value=/^--_?press-/]",
    message:
      'An inline style never sets the press (--press-* / --_press-*): a key names its press in its stylesheet.',
  },
];
