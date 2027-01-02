#!/usr/bin/env node
import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap2 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar2 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar2(node) || isCollection(node)) && !!node.anchor;
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap2;
    exports.isNode = isNode;
    exports.isPair = isPair;
    exports.isScalar = isScalar2;
    exports.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    function visit_(key, node, visitor, path) {
      const ctrl = callVisitor(key, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visit_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = visit_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path) {
      const ctrl = await callVisitor(key, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visitAsync_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path) {
      if (typeof visitor === "function")
        return visitor(key, node, path);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path);
      return void 0;
    }
    function replaceNode(key, path, node) {
      const parent = path[path.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name2 = parts.shift();
        switch (name2) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name2}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name2 = `${prefix}${i}`;
        if (!exclude.has(name2))
          return name2;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count: count2, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count2);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found);
          if (!data) {
            toJS.toJS(found, null, ctx);
            data = anchors2.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count2 = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count2)
            count2 = c;
        }
        return count2;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path, value) {
      let v = value;
      for (let i = path.length - 1; i >= 0; --i) {
        const k = path[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path, value) {
        if (isEmptyPath(path))
          this.add(value);
        else {
          const [key, ...rest] = path;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        const [key, ...rest] = path;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        const [key, ...rest] = path;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text2, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text2;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text2.length <= endStep)
        return text2;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text2, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text2[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text2[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text2, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text2[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text2[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text2;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text2;
      if (onFold)
        onFold();
      let res = text2.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text2.length;
        if (fold === 0)
          res = `
${indent}${text2.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text2[fold]}\\`;
          res += `
${indent}${text2.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text2, i, indent) {
      let end = i;
      let start = i + 1;
      let ch = text2[start];
      while (ch === " " || ch === "	") {
        if (i < start + indent) {
          ch = text2[++i];
        } else {
          do {
            ch = text2[++i];
          } while (ch && ch !== "\n");
          end = i;
          start = i + 1;
          ch = text2[start];
        }
      }
      return end;
    }
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str[i] === "\n") {
          if (i - start > limit)
            return true;
          start = i + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str += "\n";
                  i += 2;
                }
                str += indent;
                if (json[i + 2] === " ")
                  str += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str = start ? str + json.slice(start) : json;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt2 = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt2.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt2.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt2.indent === "number" ? " ".repeat(opt2.indent) : "  ",
        inFlow,
        options: opt2
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name2 = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name2} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str = start;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap;
    exports.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt2) => intResolve(str, 2, 8, opt2),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt2) => intResolve(str, 0, 10, opt2),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt2) => intResolve(str, 2, 16, opt2),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n2 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt2) => intResolve(str, 2, 2, opt2),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt2) => intResolve(str, 1, 8, opt2),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt2) => intResolve(str, 0, 10, opt2),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt2) => intResolve(str, 2, 16, opt2),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt2 = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt2;
        let { version } = opt2;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name2) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name2 || prev.has(name2) ? anchors.findNewAnchor(name2 || "a", prev) : name2;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        if (Collection.isEmptyPath(path)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        if (Collection.isEmptyPath(path))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path) {
        if (Collection.isEmptyPath(path))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        if (Collection.isEmptyPath(path)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt2;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt2 = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt2 = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt2 = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt2)
          this.schema = new Schema.Schema(Object.assign(opt2, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count: count2, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count2);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents2) {
      if (identity.isCollection(contents2))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name2, pos, code, message) {
        super();
        this.name = name2;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count2 = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count2 = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count2);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap2 = fc.start.source === "{";
      const fcName = isMap2 ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap2 ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap2 && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap2 && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap2 && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap2) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap2 ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name2 = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name2} must end with a ${expectedEnd}` : `${name2} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + lm;
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path) => {
      let item = cst;
      for (const [field, index] of path) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path) => {
      const parent = visit.itemAtPath(cst, path.slice(0, -1));
      const field = path[path.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path, item, visitor) {
      let ctrl = visitor(item, path);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
    }
    exports.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar2 = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar2;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list2, type) {
      for (let i = 0; i < list2.length; ++i)
        if (list2[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list2) {
      for (let i = 0; i < list2.length; ++i) {
        switch (list2[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser2 = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser2;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument2(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse4(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument2(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse4;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument2;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity.isAlias;
    exports.isCollection = identity.isCollection;
    exports.isDocument = identity.isDocument;
    exports.isMap = identity.isMap;
    exports.isNode = identity.isNode;
    exports.isPair = identity.isPair;
    exports.isScalar = identity.isScalar;
    exports.isSeq = identity.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit.visit;
    exports.visitAsync = visit.visitAsync;
  }
});

// src/cli.ts
import { readFileSync as readFileSync5, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join5 } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// packages/core/src/attribution.ts
var EVIDENCE_KINDS = ["actor", "triggering-actor", "pull-request-author", "commit-author", "co-author", "branch", "environment"];
var ACCOUNTS = ["actor", "triggering-actor"];
var PUSH_EVIDENCE = ["commit-author", "co-author", "branch", "environment"];
var KNOWN_AGENTS = [
  // Copilot's commits and trailers carry its login in a no-reply address, whatever name they give.
  { id: "copilot", logins: ["Copilot"], emails: [], branchPrefixes: ["copilot/"], env: [] },
  { id: "claude", logins: ["claude[bot]"], emails: ["noreply@anthropic.com"], branchPrefixes: ["claude/"], env: ["CLAUDECODE"] },
  { id: "codex", logins: ["chatgpt-codex-connector[bot]"], emails: ["noreply@openai.com"], branchPrefixes: ["codex/"], env: ["CODEX_THREAD_ID", "CODEX_SANDBOX", "CODEX_CI"] },
  { id: "cursor", logins: ["cursor[bot]"], emails: ["cursoragent@cursor.com"], branchPrefixes: ["cursor/"], env: ["CURSOR_AGENT"] },
  { id: "devin", logins: ["devin-ai-integration[bot]"], emails: [], branchPrefixes: ["devin/"], env: [] },
  { id: "jules", logins: ["google-labs-jules[bot]"], emails: [], branchPrefixes: [], env: [] },
  { id: "opencode", logins: ["opencode-agent[bot]"], emails: ["noreply@opencode.ai", "opencode@opencode.ai"], branchPrefixes: ["opencode/"], env: ["OPENCODE"] },
  { id: "gemini", logins: ["gemini-code-assist[bot]"], emails: ["gemini-code-assist@google.com"], branchPrefixes: [], env: ["GEMINI_CLI"] },
  { id: "amp", logins: [], emails: ["amp@ampcode.com"], branchPrefixes: [], env: [] },
  { id: "aider", logins: [], emails: ["aider@aider.chat"], branchPrefixes: [], env: [] }
];
var AGENT_VARIABLE = "PUSHFUSE_AGENT";
var UNKNOWN = "unknown";
var ID = /^[a-z0-9][a-z0-9._-]{0,38}(\[bot\])?$/;
var UNNAMED = /* @__PURE__ */ new Set(["1", "true", "yes", "on"]);
var OFF = /* @__PURE__ */ new Set(["", "0", "false", "no", "off"]);
var MAX_VALUE = 200;
var MAX_EVIDENCE = 20;
var lower = (s) => s.toLowerCase();
var BY_LOGIN = new Map(KNOWN_AGENTS.flatMap((a) => a.logins.map((l) => [lower(l), a.id])));
var BY_EMAIL = new Map(KNOWN_AGENTS.flatMap((a) => a.emails.map((e) => [lower(e), a.id])));
var BY_VARIABLE = new Map(KNOWN_AGENTS.flatMap((a) => a.env.map((v) => [v, a.id])));
var KNOWN_IDS = new Set(KNOWN_AGENTS.map((a) => a.id));
var VARIABLES = [...BY_VARIABLE.keys(), AGENT_VARIABLE];
var ALIASES = /* @__PURE__ */ new Map([
  ["claude-code", "claude"],
  ["gemini-cli", "gemini"],
  ["agent", null],
  ["copilot-swe-agent[bot]", "copilot"]
]);
function agentOfLogin(login) {
  const l = lower(login.trim());
  return BY_LOGIN.get(l) ?? (l.endsWith("[bot]") && ID.test(l) ? agentOfId(l) : null);
}
var NOREPLY = /^(?:\d+\+)?([^@+]+)@users\.noreply\.github\.com$/i;
function agentOfAddress(email) {
  const address = email.trim();
  const known = BY_EMAIL.get(lower(address));
  if (known) return known;
  const login = NOREPLY.exec(address)?.[1];
  return login ? agentOfLogin(login) : null;
}
function agentOfBranch(branch) {
  const b = lower(branch);
  return KNOWN_AGENTS.find((a) => a.branchPrefixes.some((p) => b.startsWith(p) && b.length > p.length))?.id ?? null;
}
function agentOfId(id) {
  if (id === UNKNOWN) return null;
  const alias = ALIASES.get(id);
  return alias !== void 0 ? alias : BY_LOGIN.get(id) ?? id;
}
var agentOfName = (name2) => ID.test(name2) && !UNNAMED.has(name2) && !OFF.has(name2) ? agentOfId(name2) : null;
function agentOfVariable(value) {
  if (value === AGENT_VARIABLE) return null;
  const prefix = `${AGENT_VARIABLE}=`;
  if (!value.startsWith(prefix)) return BY_VARIABLE.get(value);
  return agentOfName(value.slice(prefix.length)) ?? void 0;
}
var AGENT_OF = {
  actor: agentOfLogin,
  "triggering-actor": agentOfLogin,
  "pull-request-author": agentOfLogin,
  "commit-author": agentOfAddress,
  "co-author": agentOfAddress,
  branch: agentOfBranch,
  environment: agentOfVariable
};
var UNSAFE = /[\s\p{Cc}\p{Cf}\p{Cs}]/u;
function clip(value) {
  if (value.length <= MAX_VALUE) return value;
  const end = /[\uD800-\uDBFF]/.test(value[MAX_VALUE - 2]) ? MAX_VALUE - 2 : MAX_VALUE - 1;
  return `${value.slice(0, end)}\u2026`;
}
function evidenceFor(kind, raw) {
  const trimmed = kind === "commit-author" || kind === "co-author" ? lower(raw.trim()) : raw.trim();
  if (trimmed === "" || UNSAFE.test(trimmed)) return void 0;
  const value = clip(trimmed);
  const agent = AGENT_OF[kind](value);
  if (agent === void 0 || agent === null && kind !== "environment") return void 0;
  return { kind, value, agent, strength: ACCOUNTS.includes(kind) ? "confirmed" : "likely" };
}
var CO_AUTHOR = /^co-authored-by:[^<>\r\n]*<([^<>\s]+)>[ \t]*\r?$/gim;
function variableEvidence(name2, value) {
  const given = lower(value.trim());
  if (OFF.has(given)) return void 0;
  if (name2 !== AGENT_VARIABLE) return evidenceFor("environment", name2);
  return evidenceFor("environment", agentOfName(given) === null ? name2 : `${name2}=${given}`);
}
var startedTheRun = (e) => e.kind === "actor";
var isLikely = (e) => e.strength === "likely";
var startedThisAttempt = (e) => e.kind === "triggering-actor";
function firstForEach(list2) {
  const first = /* @__PURE__ */ new Map();
  for (const e of list2) if (e.agent !== null && !first.has(e.agent)) first.set(e.agent, e);
  return first;
}
function settle(found) {
  const seen = /* @__PURE__ */ new Set();
  const all = [];
  for (const e of found) {
    if (!e) continue;
    const key = `${e.kind}\0${e.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(e);
  }
  if (all.length <= MAX_EVIDENCE) return all;
  const kept = /* @__PURE__ */ new Set();
  const keep = (list2) => {
    for (const e of list2) if (kept.size < MAX_EVIDENCE) kept.add(e);
  };
  for (const group of [startedTheRun, isLikely, startedThisAttempt]) keep([...firstForEach(all.filter(group)).values()].slice(0, 2));
  const first = firstForEach(all);
  keep([...first].filter(([agent]) => KNOWN_IDS.has(agent)).map(([, e]) => e));
  keep(first.values());
  keep(all);
  return all.filter((e) => kept.has(e));
}
function gather(facts) {
  const found = [];
  if (facts.actor) found.push(evidenceFor("actor", facts.actor));
  if (facts.triggeringActor) found.push(evidenceFor("triggering-actor", facts.triggeringActor));
  if (facts.pullRequestAuthor) found.push(evidenceFor("pull-request-author", facts.pullRequestAuthor));
  if (facts.branch) found.push(evidenceFor("branch", facts.branch.replace(/^refs\/heads\//, "")));
  for (const name2 of VARIABLES) {
    const value = facts.env?.[name2];
    if (value !== void 0) found.push(variableEvidence(name2, value));
  }
  for (const commit of facts.commits ?? []) {
    if (commit.authorEmail) found.push(evidenceFor("commit-author", commit.authorEmail));
    const message = commit.message ?? "";
    const body = message.includes("\n") ? message.slice(message.indexOf("\n") + 1) : "";
    for (const [, email] of body.matchAll(CO_AUTHOR)) found.push(evidenceFor("co-author", email));
  }
  return settle(found);
}
var agentsIn = (list2) => new Set(list2.flatMap((e) => e.agent === null ? [] : [e.agent]));
function attribute(evidence) {
  const list2 = [...evidence];
  const answer = (agent, confidence) => ({ agent, confidence, evidence: list2 });
  const unknown = answer(null, "unknown");
  const named = (group) => [...agentsIn(list2.filter(group))];
  const actor = named(startedTheRun);
  if (actor.length > 0) return actor.length === 1 ? answer(actor[0], "confirmed") : unknown;
  const likely = named(isLikely);
  const attempt = named(startedThisAttempt);
  if (likely.length > 1) return unknown;
  if (likely.length === 1) return answer(likely[0], attempt.length === 1 && attempt[0] === likely[0] ? "confirmed" : "likely");
  return attempt.length === 1 ? answer(attempt[0], "confirmed") : unknown;
}
var attributeFacts = (facts) => attribute(gather(facts));
var attributeEvidence = (found) => attribute(settle(found));
var PHRASE = {
  actor: (v) => `the run was started by ${v}`,
  "triggering-actor": (v) => `this attempt was started by ${v}`,
  "pull-request-author": (v) => `the pull request was opened by ${v}`,
  "commit-author": (v) => `a commit is authored by ${v}`,
  "co-author": (v) => `a commit is co-authored by ${v}`,
  branch: (v) => `the branch is ${v}`,
  environment: (v) => `the shell has ${v.includes("=") ? v : `${v} set`}`
};
var phrase = (e) => PHRASE[e.kind](e.value);
function phrases(list2) {
  const all = list2.map(phrase);
  return all.length < 3 ? all.join(" and ") : `${all.slice(0, -1).join(", ")}, and ${all.at(-1)}`;
}
var label = (a) => a.agent === null ? UNKNOWN : `${a.agent}, ${a.confidence}`;
function describe(a) {
  if (a.evidence.length === 0) return `${UNKNOWN}: nothing points to an agent.`;
  if (a.agent === null) {
    const why = agentsIn(a.evidence).size > 1 ? "the evidence points to more than one agent" : "an agent is at work, but nothing says which";
    return `${UNKNOWN}: ${why}: ${phrases(a.evidence)}.`;
  }
  const decided = (e) => e.agent === a.agent && e.strength === a.confidence;
  const rest = a.evidence.filter((e) => !decided(e));
  const also = rest.length ? ` Also seen: ${phrases(rest)}.` : "";
  return `${label(a)}: ${phrases(a.evidence.filter(decided))}.${also}`;
}
function parseAttribution(v, kinds = EVIDENCE_KINDS) {
  if (typeof v !== "object" || v === null) return void 0;
  const { evidence } = v;
  if (!Array.isArray(evidence)) return void 0;
  return attributeEvidence(evidence.map((item) => parseEvidence(item, kinds)));
}
function parseEvidence(v, kinds = EVIDENCE_KINDS) {
  if (typeof v !== "object" || v === null) return void 0;
  const { kind, value } = v;
  if (!kinds.includes(kind) || typeof value !== "string") return void 0;
  return evidenceFor(kind, value);
}

// packages/core/src/money.ts
var usd = (n) => n > 0 && n < 0.01 ? "<$0.01" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// packages/core/src/pricing.ts
var PRICE_LIST = { version: "2026-12-30" };
var LINUX_X64 = { 1: 2e-3, 2: 6e-3, 4: 0.012, 8: 0.022, 16: 0.042, 32: 0.082, 64: 0.162, 96: 0.252 };
var LINUX_ARM = { 2: 5e-3, 4: 8e-3, 8: 0.014, 16: 0.026, 32: 0.05, 64: 0.098 };
var WINDOWS_X64 = { 2: 0.01, 4: 0.022, 8: 0.042, 16: 0.082, 32: 0.162, 64: 0.322, 96: 0.552 };
var WINDOWS_ARM = { 2: 8e-3, 4: 0.014, 8: 0.026, 16: 0.05, 32: 0.098, 64: 0.194 };
var GPU_4_CORE = { linux: 0.052, windows: 0.102 };
var HOSTED_DEFAULT_TIMEOUT = 360;
var SLIM_TIMEOUT = 15;
function priceRunner(labels) {
  const label2 = labels.join(", ") || "unknown";
  const all = labels.map((l2) => l2.toLowerCase());
  const base = { label: label2, macos: false, defaultTimeout: HOSTED_DEFAULT_TIMEOUT, standard: true, selfHosted: false, guessed: false };
  const otherHost = all.some((x) => /^(depot|namespace|nscloud|blacksmith|buildjet|warp)-/.test(x));
  if (all.includes("self-hosted") || otherHost) return { ...base, usdPerMinute: 0, standard: false, selfHosted: true };
  if (all.some((x) => x.includes("gpu"))) {
    const os = all.some((x) => x.includes("windows")) ? "windows" : "linux";
    return { ...base, usdPerMinute: GPU_4_CORE[os], standard: false, guessed: true };
  }
  const l = all.find((x) => /ubuntu|linux|windows|macos/.test(x)) ?? all[0] ?? "";
  if (l === "ubuntu-slim") return { ...base, usdPerMinute: 2e-3, defaultTimeout: SLIM_TIMEOUT };
  if (/^macos-/.test(l)) {
    if (/xlarge$/.test(l)) return { ...base, macos: true, usdPerMinute: 0.102, standard: false };
    if (/large$/.test(l)) return { ...base, macos: true, usdPerMinute: 0.077, standard: false };
    return { ...base, macos: true, usdPerMinute: 0.062 };
  }
  if (/^ubuntu-(latest|\d\d\.\d\d)$/.test(l)) return { ...base, usdPerMinute: 6e-3 };
  if (/^ubuntu-\d\d\.\d\d-arm$/.test(l)) return { ...base, usdPerMinute: 5e-3 };
  if (/^windows-(latest|20\d\d)$/.test(l)) return { ...base, usdPerMinute: 0.01 };
  if (/^windows-\d\d-arm$/.test(l)) return { ...base, usdPerMinute: 0.01 };
  const cores = Number(/(\d+)[-_ ]?(?:v?cpus?|cores?)\b/.exec(l)?.[1] ?? 0);
  if (cores) {
    const arm2 = /arm/.test(l);
    const table2 = /windows/.test(l) ? arm2 ? WINDOWS_ARM : WINDOWS_X64 : arm2 ? LINUX_ARM : LINUX_X64;
    const usd2 = table2[cores];
    if (usd2 !== void 0) return { ...base, usdPerMinute: usd2, standard: false, guessed: true };
  }
  return { ...base, usdPerMinute: /windows/.test(l) ? 0.01 : 6e-3, standard: false, guessed: true };
}
var billedMinutes = (minutes) => minutes <= 0 ? 0 : Math.max(1, Math.ceil(minutes));

// packages/core/src/sources.ts
var basis = (source) => source === "invoiced" ? { source } : { source, prices: PRICE_LIST.version };
var HOW = {
  estimated: "the jobs the workflow files start",
  measured: "how long the jobs GitHub ran took",
  invoiced: "GitHub's billing usage report"
};
function sourceNote(source) {
  if (source === "invoiced") return `Invoiced dollars come from ${HOW.invoiced}.`;
  return `Dollars are ${source}: ${HOW[source]}, at GitHub's list prices of ${PRICE_LIST.version}, before the usage your plan includes.`;
}

// src/config.ts
var import_yaml = __toESM(require_dist(), 1);
import { readFileSync } from "node:fs";
import { join } from "node:path";
var CONFIG_FILE = ".pushfuse.yml";
var DEFAULTS = {
  limits: { pushesPerHour: 10, usdPerBranchPerDay: 20, usdPerDay: 50 },
  assumeMinutes: 5,
  onlyAgents: false,
  publicRepo: false
};
var ConfigError = class extends Error {
};
var KEYS = ["limits", "assume-minutes", "only-agents", "public-repo"];
var LIMIT_KEYS = ["pushes-per-hour", "usd-per-branch-per-day", "usd-per-day"];
function parseConfig(text2) {
  const raw = (0, import_yaml.parse)(text2) ?? {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new ConfigError(`${CONFIG_FILE} should be a list of settings`);
  const top = raw;
  const limits = top.limits ?? {};
  const unknown = [
    ...Object.keys(top).filter((k) => !KEYS.includes(k)),
    ...Object.keys(limits).filter((k) => !LIMIT_KEYS.includes(k)).map((k) => `limits.${k}`)
  ];
  if (unknown.length) throw new ConfigError(`${CONFIG_FILE} has unknown settings: ${unknown.join(", ")}`);
  const num = (from, key, fallback) => {
    const v = from[key];
    if (v === void 0) return fallback;
    if (typeof v !== "number" || !(v >= 0)) throw new ConfigError(`${CONFIG_FILE}: ${key} should be a number, 0 or more`);
    return v;
  };
  const bool = (key, fallback) => {
    const v = top[key];
    if (v === void 0) return fallback;
    if (typeof v !== "boolean") throw new ConfigError(`${CONFIG_FILE}: ${key} should be true or false`);
    return v;
  };
  return {
    limits: {
      pushesPerHour: num(limits, "pushes-per-hour", DEFAULTS.limits.pushesPerHour),
      usdPerBranchPerDay: num(limits, "usd-per-branch-per-day", DEFAULTS.limits.usdPerBranchPerDay),
      usdPerDay: num(limits, "usd-per-day", DEFAULTS.limits.usdPerDay)
    },
    assumeMinutes: num(top, "assume-minutes", DEFAULTS.assumeMinutes),
    onlyAgents: bool("only-agents", DEFAULTS.onlyAgents),
    publicRepo: bool("public-repo", DEFAULTS.publicRepo)
  };
}
function loadConfig(root) {
  let text2;
  try {
    text2 = readFileSync(join(root, CONFIG_FILE), "utf8");
  } catch {
    return DEFAULTS;
  }
  return parseConfig(text2);
}

// src/estimate.ts
var plainName = (name2) => name2.split(" / ").map((part) => part.replace(/ \([^()]*\)$/, "")).join(" / ");
function history(durations, path, names) {
  const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const name2 of names) {
    const pattern = plainName(name2).split(/\$\{\{.*?\}\}/).map(literal).join(".*");
    const re = new RegExp(`^${path === void 0 ? "(?:.* / )?" : ""}${pattern}$`);
    const hits = Object.entries(durations).filter(([key]) => {
      const at = key.indexOf("::");
      return (path === void 0 || key.slice(0, at) === path) && re.test(key.slice(at + 2));
    }).map(([, seen]) => seen);
    if (hits.length === 0) continue;
    const runs = hits.reduce((n, h) => n + h.runs, 0);
    return {
      average: hits.reduce((n, h) => n + h.average * h.runs, 0) / runs,
      longest: Math.max(...hits.map((h) => h.longest)),
      runs
    };
  }
  return void 0;
}
var rate = (job, o) => o.publicRepo && job.runner.standard ? 0 : job.runner.usdPerMinute;
function expectedMinutes(job, o) {
  const seen = history(o.durations ?? {}, job.startedBy, [job.fullName]);
  return Math.min(job.timeout, seen?.average ?? o.assumeMinutes ?? 5);
}
var isMeasured = (o) => Object.keys(o.durations ?? {}).length > 0;
var total = (jobs, minutes, o) => jobs.reduce((sum, j) => sum + billedMinutes(minutes(j)) * rate(j, o), 0);
var lowestCost = (jobs, o) => total(jobs.filter((j) => !j.maybe), () => 1, o);
var expectedCost = (jobs, o) => total(jobs, (j) => expectedMinutes(j, o), o);
var worstCost = (jobs, o) => total(jobs, (j) => j.timeout, o);
function burstCost(jobs, pushes, gap, minutes, o) {
  if (pushes < 1) return 0;
  const last = total(jobs, minutes, o);
  const earlier = total(jobs, (j) => j.cancelledByNewerPush ? Math.min(minutes(j), gap) : minutes(j), o);
  return last + earlier * (pushes - 1);
}

// src/edit.ts
var import_yaml3 = __toESM(require_dist(), 1);

// src/workflow.ts
var import_yaml2 = __toESM(require_dist(), 1);

// src/expr.ts
var UNKNOWN2 = /* @__PURE__ */ Symbol("unknown");
var YOU = "(you)";
var Json = class {
  value;
  constructor(value) {
    this.value = value;
  }
};
function tokenize(src) {
  const out = [];
  const re = /\s*(?:'((?:[^']|'')*)'|(-?\d+(?:\.\d+)?)(?![\w.])|([A-Za-z_][\w-]*(?:\.(?:[A-Za-z_][\w-]*|\*)|\[(?:'[^']*'|\d+)\])*)|(&&|\|\||[=!<>]=|[!<>(),]))/y;
  let end = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    end = re.lastIndex;
    if (m[1] !== void 0) out.push({ t: "str", v: m[1].replaceAll("''", "'") });
    else if (m[2] !== void 0) out.push({ t: "num", v: m[2] });
    else if (m[3] !== void 0) out.push({ t: "id", v: m[3].replace(/\['([^']*)'\]/g, ".$1") });
    else out.push({ t: "op", v: m[4] });
  }
  if (src.slice(end).trim()) throw new SyntaxError(`cannot read expression: ${src}`);
  return out;
}
var truthy = (v) => v === UNKNOWN2 ? UNKNOWN2 : !(v === null || v === false || v === "" || v === 0);
var toNumber = (v) => v === null || v === "" ? 0 : typeof v === "number" ? v : v instanceof Json ? NaN : Number(v);
function looseEqual(a, b) {
  if (a === UNKNOWN2 || b === UNKNOWN2) return UNKNOWN2;
  if (typeof a === "string" && typeof b === "string") {
    const other = a === YOU ? b : b === YOU ? a : void 0;
    if (other && other !== YOU && !/bot\]?$/i.test(other)) return UNKNOWN2;
    return a.toLowerCase() === b.toLowerCase();
  }
  if (a === null && b === null) return true;
  if (a instanceof Json || b instanceof Json) return a === b;
  return typeof a === typeof b ? a === b : toNumber(a) === toNumber(b);
}
var Parser = class {
  i = 0;
  tokens;
  ctx;
  guess;
  constructor(tokens, ctx, guess) {
    this.tokens = tokens;
    this.ctx = ctx;
    this.guess = guess;
  }
  parse() {
    const v = this.or();
    if (this.i < this.tokens.length) throw new SyntaxError("unexpected token");
    return v;
  }
  take(op) {
    const tok = this.tokens[this.i];
    if (tok?.t === "op" && tok.v === op) {
      this.i++;
      return true;
    }
    return false;
  }
  or() {
    let a = this.and();
    while (this.take("||")) {
      const b = this.and();
      const t = truthy(a);
      a = t === true ? a : t === false ? b : this.guess && truthy(b) === true ? b : UNKNOWN2;
    }
    return a;
  }
  and() {
    let a = this.compare();
    while (this.take("&&")) {
      const b = this.compare();
      const t = truthy(a);
      a = t === false ? a : t === true ? b : truthy(b) === false ? b : UNKNOWN2;
    }
    return a;
  }
  compare() {
    const a = this.unary();
    for (const op of ["==", "!=", "<=", ">=", "<", ">"]) {
      if (!this.take(op)) continue;
      const b = this.unary();
      if (op === "==") return looseEqual(a, b);
      if (op === "!=") {
        const eq = looseEqual(a, b);
        return eq === UNKNOWN2 ? UNKNOWN2 : !eq;
      }
      if (a === UNKNOWN2 || b === UNKNOWN2) return UNKNOWN2;
      const [x, y] = [toNumber(a), toNumber(b)];
      return op === "<" ? x < y : op === ">" ? x > y : op === "<=" ? x <= y : x >= y;
    }
    return a;
  }
  unary() {
    if (this.take("!")) {
      const t = truthy(this.unary());
      return t === UNKNOWN2 ? UNKNOWN2 : !t;
    }
    if (this.take("(")) {
      const v = this.or();
      if (!this.take(")")) throw new SyntaxError("missing )");
      return v;
    }
    const tok = this.tokens[this.i++];
    if (!tok || tok.t === "op") throw new SyntaxError("unexpected end");
    if (tok.t === "str") return tok.v;
    if (tok.t === "num") return Number(tok.v);
    if (this.take("(")) {
      const args = [];
      if (!this.take(")")) {
        do
          args.push(this.or());
        while (this.take(","));
        if (!this.take(")")) throw new SyntaxError("missing )");
      }
      return this.call(tok.v.toLowerCase(), args);
    }
    const name2 = tok.v.toLowerCase();
    if (name2 === "true") return true;
    if (name2 === "false") return false;
    if (name2 === "null") return null;
    return name2 in this.ctx ? this.ctx[name2] : UNKNOWN2;
  }
  call(name2, args) {
    if (name2 === "always" || name2 === "success") return true;
    if (name2 === "failure" || name2 === "cancelled") return false;
    if (args.includes(UNKNOWN2)) return UNKNOWN2;
    const [list2] = args;
    if (name2 === "fromjson") return parseJson(list2);
    if (list2 instanceof Json) {
      const items = Object.values(list2.value).map((v) => v !== null && typeof v === "object" ? new Json(v) : v);
      if (name2 === "contains") {
        const hits = items.map((v) => looseEqual(v, args[1] ?? null));
        return hits.includes(true) || (hits.includes(UNKNOWN2) ? UNKNOWN2 : false);
      }
      if (name2 === "join") return items.map((v) => String(v ?? "")).join(args[1] === void 0 ? "," : String(args[1]));
      return UNKNOWN2;
    }
    if (args.some((a) => a instanceof Json)) return UNKNOWN2;
    if (name2 === "join") return String(list2 ?? "");
    const s = args.map((a) => String(a ?? "").toLowerCase());
    if (name2 === "contains") return args[1] === YOU ? UNKNOWN2 : s[0].includes(s[1]);
    if (name2 === "startswith") return s[0].startsWith(s[1]);
    if (name2 === "endswith") return s[0].endsWith(s[1]);
    if (name2 === "format") return String(args[0]).replace(/\{(\d+)\}/g, (_, n) => String(args[Number(n) + 1] ?? ""));
    return UNKNOWN2;
  }
};
function parseJson(text2) {
  if (typeof text2 !== "string") return text2 ?? null;
  const value = JSON.parse(text2);
  return value !== null && typeof value === "object" ? new Json(value) : value;
}
function evaluate(src, ctx, guess = true) {
  try {
    return new Parser(tokenize(src), ctx, guess).parse();
  } catch {
    return UNKNOWN2;
  }
}
function resolve(raw, ctx, guess = true) {
  if (raw === void 0 || raw === null) return null;
  if (typeof raw !== "string") return typeof raw === "number" || typeof raw === "boolean" ? raw : UNKNOWN2;
  const whole = /^\s*\$\{\{((?:(?!\}\}).)*)\}\}\s*$/s.exec(raw);
  if (whole) return evaluate(whole[1], ctx, guess);
  let unknown = false;
  const text2 = raw.replace(/\$\{\{(.*?)\}\}/gs, (_, inner) => {
    const v = evaluate(inner, ctx, guess);
    if (v === UNKNOWN2) unknown = true;
    return String(v === UNKNOWN2 ? "" : v ?? "");
  });
  return unknown ? UNKNOWN2 : text2;
}
function condition(raw, ctx) {
  if (raw === void 0 || raw === null) return true;
  if (typeof raw !== "string") return truthy(resolve(raw, ctx));
  return truthy(raw.includes("${{") ? resolve(raw, ctx) : evaluate(raw, ctx));
}

// src/triggers.ts
function globToRegExp(pattern) {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        i++;
        if (pattern[i + 1] === "/") {
          i++;
          out += "(?:.*/)?";
        } else out += ".*";
      } else out += "[^/]*";
    } else if (c === "?" || c === "+") out += out ? c : `\\${c}`;
    else if (c === "[") {
      const end = pattern.indexOf("]", i);
      if (end < 0) out += "\\[";
      else {
        out += pattern.slice(i, end + 1);
        i = end;
      }
    } else if (c === "\\" && i + 1 < pattern.length) out += `\\${pattern[++i]}`;
    else out += c.replace(/[.^$(){}|\\/]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}
function matchesFilter(patterns, value) {
  let hit = false;
  for (const p of patterns) {
    if (p.startsWith("!")) {
      if (hit && globToRegExp(p.slice(1)).test(value)) hit = false;
    } else if (globToRegExp(p).test(value)) hit = true;
  }
  return hit;
}
var list = (v) => v === void 0 || v === null ? [] : (Array.isArray(v) ? v : [v]).map(String);
function normaliseOn(on) {
  if (typeof on === "string") return { [on]: {} };
  if (Array.isArray(on)) return Object.fromEntries(on.map((e) => [String(e), {}]));
  if (on && typeof on === "object") {
    return Object.fromEntries(
      Object.entries(on).map(([k, v]) => [k, v && typeof v === "object" ? v : {}])
    );
  }
  return {};
}
function pathsAllow(filter, files) {
  if (!files || files.length === 0) return true;
  if (filter.paths !== void 0) return files.some((f) => matchesFilter(list(filter.paths), f));
  if (filter["paths-ignore"] !== void 0) return !files.every((f) => matchesFilter(list(filter["paths-ignore"]), f));
  return true;
}
function branchAllows(filter, branch) {
  if (filter.branches !== void 0) return matchesFilter(list(filter.branches), branch);
  if (filter["branches-ignore"] !== void 0) return !matchesFilter(list(filter["branches-ignore"]), branch);
  return true;
}
function tagAllows(filter, tag) {
  if (filter.tags !== void 0) return matchesFilter(list(filter.tags), tag);
  if (filter["tags-ignore"] !== void 0) return !matchesFilter(list(filter["tags-ignore"]), tag);
  return filter.branches === void 0 && filter["branches-ignore"] === void 0;
}
function startsOnBranches(on) {
  const { push, pull_request: pr } = normaliseOn(on);
  if (pr) return true;
  if (!push) return false;
  if (push.branches === void 0) return push["branches-ignore"] !== void 0 || push.tags === void 0 && push["tags-ignore"] === void 0;
  return !list(push.branches).every((b) => b === "main" || b === "master");
}
function eventsFor(on, s) {
  const events = normaliseOn(on);
  const out = [];
  const push = events.push;
  if (s.tag !== void 0) return push && tagAllows(push, s.tag) ? ["push"] : [];
  if (push) {
    const branchFilter = push.branches !== void 0 || push["branches-ignore"] !== void 0;
    const tagsOnly = !branchFilter && (push.tags !== void 0 || push["tags-ignore"] !== void 0);
    if (!tagsOnly && branchAllows(push, s.branch) && pathsAllow(push, s.files)) out.push("push");
  }
  if (s.pullRequest && s.branch !== s.defaultBranch) {
    for (const name2 of ["pull_request", "pull_request_target"]) {
      const pr = events[name2];
      if (!pr) continue;
      const synced = pr.types === void 0 || list(pr.types).includes("synchronize");
      if (synced && branchAllows(pr, s.defaultBranch) && pathsAllow(pr, s.prFiles)) out.push(name2);
    }
  }
  return out;
}
function runsPerDay(cron) {
  const [minute, hour] = cron.trim().split(/\s+/);
  const count2 = (field, size) => {
    const hits = /* @__PURE__ */ new Set();
    for (const part of (field ?? "*").split(",")) {
      const [range = "*", step] = part.split("/");
      const [from, to] = range === "*" ? [0, size - 1] : range.split("-").map(Number);
      const last = to ?? (step ? size - 1 : from);
      for (let i = from; i <= last; i += Number(step ?? 1) || 1) hits.add(i);
    }
    return hits.size;
  };
  return count2(minute, 60) * count2(hour, 24);
}

// src/workflow.ts
var isDict = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function parseWorkflow(path, text2) {
  const doc = (0, import_yaml2.parse)(text2, { logLevel: "silent" });
  if (!isDict(doc) || !isDict(doc.jobs)) throw new Error("no jobs found");
  const jobs = Object.fromEntries(Object.entries(doc.jobs).filter((e) => isDict(e[1])));
  return {
    path,
    name: typeof doc.name === "string" ? doc.name : path,
    text: text2,
    // YAML 1.1 parsers read a bare `on` as true, so accept that spelling too.
    on: doc.on ?? doc.true,
    jobs,
    concurrency: doc.concurrency
  };
}
function parseRepo(files) {
  const repo = { workflows: [], errors: [] };
  for (const { path, text: text2 } of files) {
    try {
      repo.workflows.push(parseWorkflow(path, text2));
    } catch (e) {
      repo.errors.push({ path, message: e.message.split("\n")[0] });
    }
  }
  return repo;
}
function matrixList(raw, ctx) {
  if (raw === void 0 || raw === null) return { list: void 0, known: true };
  if (Array.isArray(raw)) return { list: raw, known: true };
  const value = resolve(raw, ctx);
  return {
    list: value instanceof Json && Array.isArray(value.value) ? value.value : void 0,
    known: resolve(raw, ctx, false) !== UNKNOWN2
  };
}
var nameIn = (o, name2) => name2 in o ? name2 : Object.keys(o).find((k) => k.toLowerCase() === name2.toLowerCase());
function readMatrix(raw, ctx) {
  if (typeof raw === "string") {
    const value = resolve(raw, ctx);
    const known2 = resolve(raw, ctx, false) !== UNKNOWN2;
    return value instanceof Json && isDict(value.value) ? { ...readMatrix(value.value, ctx), known: known2 } : { combos: [{}], known: known2 };
  }
  if (!isDict(raw)) return { combos: [{}], known: true };
  const { include: rawInclude, exclude: rawExclude, ...axes } = raw;
  const include = matrixList(rawInclude, ctx);
  const exclude = matrixList(rawExclude, ctx);
  let known = include.known && exclude.known;
  let combos = [{}];
  let hasAxis = false;
  for (const [key, values] of Object.entries(axes)) {
    const axis = matrixList(values, ctx);
    known &&= axis.known;
    const options = axis.list ?? [resolve(values, ctx)];
    if (options.length === 0) continue;
    hasAxis = true;
    combos = combos.flatMap((c) => options.map((o) => ({ ...c, [key]: o })));
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const has = (c, k, v) => same(c[nameIn(c, k) ?? k], v);
  for (const x of (exclude.list ?? []).filter(isDict)) {
    combos = combos.filter((c) => !Object.entries(x).every(([k, v]) => has(c, k, v)));
  }
  const extra = [];
  const original = hasAxis ? combos.map((c) => ({ ...c })) : [];
  for (const inc of (include.list ?? []).filter(isDict)) {
    let merged = false;
    original.forEach((o, i) => {
      if (!Object.entries(inc).every(([k, v]) => nameIn(o, k) === void 0 || has(o, k, v))) return;
      for (const [k, v] of Object.entries(inc)) combos[i][nameIn(combos[i], k) ?? k] = v;
      merged = true;
    });
    if (!merged) extra.push({ ...inc });
  }
  combos = hasAxis ? [...combos, ...extra] : extra.length ? extra : [{}];
  return { combos: combos.slice(0, 256), known };
}
function flatten(prefix, value, into) {
  if (isDict(value)) for (const [k, v] of Object.entries(value)) flatten(`${prefix}.${k.toLowerCase()}`, v, into);
  else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") into[prefix] = value;
}
var PER_PUSH = ["github.run_id", "github.run_number", "github.sha", "github.event.after", "github.event.pull_request.head.sha"];
function cancelsOldRuns(concurrency, ctx) {
  if (!isDict(concurrency) || resolve(concurrency["cancel-in-progress"], ctx) !== true) return false;
  const nameFor = (push) => resolve(concurrency.group, { ...ctx, ...Object.fromEntries(PER_PUSH.map((k) => [k, push])) });
  const [first, second] = [nameFor("1"), nameFor("2")];
  if (first === UNKNOWN2) return !PER_PUSH.some((k) => String(concurrency.group).includes(k));
  return first === second;
}
function contextFor(event, s, o) {
  const onPr = event === "pull_request";
  const onDefault = event === "pull_request_target" || event === "workflow_run";
  const branch = onDefault ? s.defaultBranch : s.branch;
  const ctx = {
    "github.workflow": "workflow",
    "github.event_name": event,
    "github.ref": onPr ? "refs/pull/1/merge" : s.tag !== void 0 && !onDefault ? `refs/tags/${s.tag}` : `refs/heads/${branch}`,
    "github.ref_name": onPr ? "1/merge" : s.tag !== void 0 && !onDefault ? s.tag : branch,
    "github.ref_type": s.tag !== void 0 && !onDefault ? "tag" : "branch",
    "github.event.repository.default_branch": s.defaultBranch,
    "github.event.repository.private": !o.publicRepo,
    "github.event.repository.fork": false,
    "github.event.workflow_run.conclusion": "success",
    "github.event.workflow_run.head_branch": s.branch,
    "github.event.deleted": false,
    "github.actor": YOU,
    "github.triggering_actor": YOU,
    "github.event.sender.login": YOU,
    "github.event.sender.type": "User"
  };
  if (event === "pull_request" || event === "pull_request_target") {
    Object.assign(ctx, {
      "github.event.action": "synchronize",
      "github.head_ref": s.branch,
      "github.base_ref": s.defaultBranch,
      "github.event.pull_request.number": 1,
      "github.event.number": 1,
      "github.event.pull_request.merged": false,
      "github.event.pull_request.draft": false,
      "github.event.pull_request.state": "open",
      "github.event.pull_request.user.login": YOU,
      "github.event.pull_request.user.type": "User",
      "github.event.pull_request.head.repo.fork": Boolean(o.fork),
      "github.event.pull_request.labels.*.name": "",
      "github.event.pull_request.head.ref": s.branch,
      "github.event.pull_request.base.ref": s.defaultBranch
    });
  } else Object.assign(ctx, { "github.head_ref": "", "github.base_ref": "" });
  if (o.repository) {
    ctx["github.repository"] = o.repository;
    ctx["github.repository_owner"] = o.repository.split("/")[0];
    ctx["github.event.repository.full_name"] = o.repository;
    if (ctx["github.event.action"] === "synchronize") {
      ctx["github.event.pull_request.head.repo.full_name"] = o.fork ? `${YOU}/fork` : o.repository;
      ctx["github.event.pull_request.base.repo.full_name"] = o.repository;
    }
  }
  return ctx;
}
function matrixRunner(raw, combo) {
  if (typeof raw !== "string") return raw;
  const path = /^\s*\$\{\{\s*matrix((?:\.[\w-]+|\['[^']+'\])+)\s*\}\}\s*$/i.exec(raw)?.[1];
  if (!path) return raw;
  let value = combo;
  for (const part of path.matchAll(/\.([\w-]+)|\['([^']+)'\]/g)) {
    if (!isDict(value)) return raw;
    const name2 = (part[1] ?? part[2]).toLowerCase();
    const key = Object.keys(value).find((k) => k.toLowerCase() === name2);
    if (key === void 0) return raw;
    value = value[key];
  }
  const labels = isDict(value) ? value.labels ?? value.group : value;
  if (Array.isArray(labels) && labels.length && labels.every((label2) => typeof label2 === "string")) return value;
  return isDict(value) && typeof labels === "string" ? value : raw;
}
function runnerLabels(raw, ctx) {
  const labels = isDict(raw) ? raw.labels ?? raw.group : raw;
  return (Array.isArray(labels) ? labels : [labels]).map((l) => {
    const v = resolve(l, ctx);
    return v === UNKNOWN2 || v === null ? String(l) : String(v);
  });
}
function calledPath(from, uses) {
  const local = /^[.$]\/(\.github\/workflows\/[^@]+)$/.exec(uses)?.[1];
  if (!local) return uses;
  const [, owner = "", ref = ""] = /^([^@]+?\/)\.github\/workflows\/[^@]+(@.+)$/.exec(from) ?? [];
  return `${owner}${local}${ref}`;
}
var needsOf = (job) => (Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : []).map(String);
var runsAfterFailure = (job) => /(always|cancelled|failure)\s*\(/i.test(String(job.if ?? ""));
var worse = (a, b) => a === "skipped" || b === "skipped" ? "skipped" : a === "maybe" || b === "maybe" ? "maybe" : "runs";
function jobStates(wf, ctx) {
  const out = /* @__PURE__ */ new Map();
  const visit = (id) => {
    const done = out.get(id);
    if (done) return done;
    const job = wf.jobs[id];
    if (!job) return { state: "runs", above: "runs", ctx };
    out.set(id, { state: "runs", above: "runs", ctx });
    const own = { ...ctx };
    let above = "runs";
    for (const n of needsOf(job)) {
      const need = visit(n);
      if (need.state !== "maybe") own[`needs.${n.toLowerCase()}.result`] = need.state === "skipped" ? "skipped" : "success";
      above = worse(above, worse(need.state, need.above));
    }
    const waits = !runsAfterFailure(job);
    const met = condition(job.if, own);
    const state = met === false || waits && above === "skipped" ? "skipped" : met === UNKNOWN2 || waits && above === "maybe" ? "maybe" : "runs";
    const result = { state, above, ctx: own };
    out.set(id, result);
    return result;
  };
  for (const id of Object.keys(wf.jobs)) visit(id);
  return out;
}
function expandJobs(wf, event, ctx, repo, caller) {
  const wfCancelled = caller.cancelled || cancelsOldRuns(wf.concurrency, ctx);
  const states = jobStates(wf, ctx);
  const out = [];
  for (const [jobId, job] of Object.entries(wf.jobs)) {
    const { state, ctx: own } = states.get(jobId);
    if (state === "skipped") continue;
    const maybe = caller.maybe || state === "maybe";
    const matrix = readMatrix(isDict(job.strategy) ? job.strategy.matrix : void 0, own);
    const open = caller.open || !matrix.known;
    for (const combo of matrix.combos) {
      const jobCtx = { ...own };
      flatten("matrix", combo, jobCtx);
      if (condition(job.if, jobCtx) === false) continue;
      const stopped = wfCancelled || cancelsOldRuns(job.concurrency, jobCtx);
      const names = [...caller.names, typeof job.name === "string" ? job.name : jobId];
      const common = { workflow: wf.path, startedBy: caller.path, jobId, fullName: names.join(" / "), event, cancelledByNewerPush: stopped, maybe, open };
      if (typeof job.uses === "string") {
        const path = calledPath(wf.path, job.uses);
        const target = [...repo.workflows, ...repo.called ?? []].find((w) => w.path === path);
        if (target && names.length < 10) {
          const inner = { ...jobCtx };
          const inputs = normaliseOn(target.on).workflow_call?.inputs;
          if (isDict(inputs)) {
            for (const [k, v] of Object.entries(inputs)) if (isDict(v)) inner[`inputs.${k.toLowerCase()}`] = resolve(v.default, inner);
          }
          if (isDict(job.with)) for (const [k, v] of Object.entries(job.with)) inner[`inputs.${k.toLowerCase()}`] = resolve(v, jobCtx);
          out.push(...expandJobs(target, event, inner, repo, { path: caller.path, names, cancelled: stopped, maybe, open }));
        } else {
          const runner2 = { ...priceRunner(["ubuntu-latest"]), label: job.uses, guessed: true };
          out.push({ ...common, runner: runner2, timeout: runner2.defaultTimeout, timeoutSet: false, external: true });
        }
        continue;
      }
      const runner = priceRunner(runnerLabels(matrixRunner(job["runs-on"], combo), jobCtx));
      const limit = resolve(job["timeout-minutes"], jobCtx);
      const minutes = typeof limit === "number" ? limit : typeof limit === "string" && limit ? Number(limit) : NaN;
      const timeoutSet = Number.isFinite(minutes);
      const timeout = !timeoutSet ? runner.defaultTimeout : runner.selfHosted ? minutes : Math.min(minutes, runner.defaultTimeout);
      out.push({ ...common, runner, timeout, timeoutSet, external: false });
    }
  }
  return out;
}
function jobsForPush(repo, scenario, options = {}) {
  const out = [];
  const started = /* @__PURE__ */ new Set();
  const queue = [];
  for (const wf of repo.workflows) for (const event of eventsFor(wf.on, scenario)) queue.push({ wf, event });
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { wf, event } = next;
    const jobs = expandJobs(wf, event, contextFor(event, scenario, options), repo, { path: wf.path, names: [], cancelled: false, maybe: false, open: false });
    out.push(...jobs);
    if (jobs.length === 0 || started.has(wf.name)) continue;
    started.add(wf.name);
    for (const follower of repo.workflows) {
      const on = normaliseOn(follower.on).workflow_run;
      if (!on || !Array.isArray(on.workflows) || !on.workflows.includes(wf.name)) continue;
      if (!branchAllows(on, scenario.branch)) continue;
      queue.push({ wf: follower, event: "workflow_run" });
    }
  }
  return out;
}

// src/edit.ts
var UnsafeEditError = class extends Error {
};
function editSafely(wf, run) {
  try {
    return run();
  } catch (e) {
    if (!(e instanceof UnsafeEditError)) throw e;
    return { path: wf.path, text: wf.text, edits: [], notes: ["could not edit it safely, so add the lines by hand"] };
  }
}
var keyOf = (p) => (0, import_yaml3.isScalar)(p.key) ? String(p.key.value) : "";
var find = (map, key) => map.items.find((p) => keyOf(p) === key);
var Layout = class {
  lines;
  jobs = [];
  /** Line of the `jobs:` key, or 0 when the file is not laid out in blocks. */
  jobsLine = 0;
  jobIndent = 2;
  text;
  constructor(text2) {
    this.text = text2;
    this.lines = text2.split("\n");
    const root = (0, import_yaml3.parseDocument)(text2, { logLevel: "silent" }).contents;
    if (!(0, import_yaml3.isMap)(root) || root.flow) return;
    const jobs = find(root, "jobs");
    if (!jobs?.key.range || !(0, import_yaml3.isMap)(jobs.value) || jobs.value.flow) return;
    this.jobsLine = this.lineOf(jobs.key.range[0]);
    const first = jobs.value.items[0]?.key.range?.[0];
    if (first !== void 0) this.jobIndent = this.columnOf(first);
    for (const pair of jobs.value.items) {
      this.jobs.push({ id: keyOf(pair), map: (0, import_yaml3.isMap)(pair.value) && !pair.value.flow ? pair.value : void 0 });
    }
  }
  lineOf(offset) {
    return this.text.slice(0, offset).split("\n").length;
  }
  columnOf(offset) {
    return offset - (this.text.lastIndexOf("\n", offset - 1) + 1);
  }
  /** Line and indent of a key inside a job. */
  keyAt(map, key) {
    const pair = find(map, key);
    const start = pair?.key.range?.[0];
    const end = pair?.value?.range?.[1];
    if (start === void 0 || end === void 0) return void 0;
    return { line: this.lineOf(start), indent: " ".repeat(this.columnOf(start)), endLine: this.lineOf(Math.max(end - 1, start)) };
  }
};
function applyEdits(wf, edits, undo) {
  const crlf = wf.text.includes("\r\n");
  const out = wf.text.split("\n");
  if (crlf && out.at(-1) !== "" && edits.some((e) => e.line > out.length)) out[out.length - 1] += "\r";
  for (const e of [...edits].sort((a, b) => b.line - a.line)) {
    out.splice(e.line - 1, e.removed?.length ?? 0, ...e.added.map((l) => crlf ? `${l}\r` : l));
  }
  const text2 = out.join("\n");
  const unsafe = () => new UnsafeEditError(`could not edit ${wf.path} safely, so it was left alone`);
  let after;
  try {
    after = parseWorkflow(wf.path, text2);
  } catch {
    throw unsafe();
  }
  const undone = Object.entries(after.jobs).flatMap(([id, job]) => {
    const old = undo(id, job);
    return old ? [[id, old]] : [];
  });
  if (JSON.stringify([wf.name, wf.on, Object.entries(wf.jobs)]) !== JSON.stringify([after.name, after.on, undone])) {
    throw unsafe();
  }
  return text2;
}
var without = (job, key) => Object.fromEntries(Object.entries(job).filter(([k]) => k !== key));

// src/fix.ts
var GROUP = "${{ github.workflow }}-${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.run_id || github.ref }}";
var PUSH_TYPES = ["opened", "synchronize", "reopened", "ready_for_review", "converted_to_draft"];
function timeoutFor(wf, id, durations, fallback) {
  const name2 = wf.jobs[id]?.name;
  const called = normaliseOn(wf.on).workflow_call !== void 0;
  const seen = history(durations, called ? void 0 : wf.path, [typeof name2 === "string" ? name2 : id]);
  return seen ? Math.min(360, Math.max(10, Math.ceil(seen.longest * 2 / 5) * 5)) : fallback;
}
function fixWorkflow(wf, durations = {}, fallbackTimeout = 30) {
  const { text: text2, path } = wf;
  const layout = new Layout(text2);
  const edits = [];
  const notes = [];
  const none2 = { path, text: text2, edits: [], notes };
  if (!layout.jobsLine) return none2;
  const events = normaliseOn(wf.on);
  const types = events.pull_request?.types;
  const otherTypes = Array.isArray(types) && types.some((t) => !PUSH_TYPES.includes(String(t)));
  const jobs = Object.values(wf.jobs);
  if (wf.concurrency === void 0 && startsOnBranches(wf.on) && !jobs.some((j) => j.concurrency !== void 0)) {
    if (events.workflow_call !== void 0) {
      notes.push("other workflows call this one, so add a concurrency group to the callers instead");
    } else if (otherTypes) {
      notes.push("it also runs when a label or title changes, and that run would cancel the tests of the last push");
    } else if (jobs.some((j) => j.environment !== void 0)) {
      notes.push("it deploys to an environment, so decide yourself whether a new push may cancel a running deploy");
    } else {
      let at = layout.jobsLine;
      while (at > 1 && layout.lines[at - 2].startsWith("#")) at--;
      edits.push({
        line: at,
        added: ["concurrency:", `  group: ${GROUP}`, "  cancel-in-progress: true", ""],
        why: "a new push stops the runs it replaces, except on the default branch"
      });
    }
  }
  for (const { id, map } of layout.jobs) {
    const job = wf.jobs[id];
    if (!job || job.uses !== void 0 || job["timeout-minutes"] !== void 0) continue;
    const runsOn = map && layout.keyAt(map, "runs-on");
    if (!runsOn) {
      notes.push(`job "${id}" is written on one line, so add timeout-minutes by hand`);
      continue;
    }
    const minutes = timeoutFor(wf, id, durations, fallbackTimeout);
    edits.push({
      line: runsOn.endLine + 1,
      added: [`${runsOn.indent}timeout-minutes: ${minutes}`],
      why: `job "${id}" could run for 6 hours`
    });
  }
  if (edits.length === 0) return none2;
  const fixed = applyEdits(
    wf,
    edits,
    (id, job) => wf.jobs[id]?.["timeout-minutes"] === void 0 ? without(job, "timeout-minutes") : job
  );
  return { path, text: fixed, edits, notes };
}
var fixRepo = (repo, durations, timeout) => repo.workflows.map((wf) => editSafely(wf, () => fixWorkflow(wf, durations, timeout)));

// src/git.ts
import { execFileSync } from "node:child_process";
import { resolve as resolve2 } from "node:path";
function gitOutput(cwd2, args, env = process.env, input) {
  return execFileSync("git", args, { cwd: cwd2, env, encoding: "utf8", input, stdio: [input === void 0 ? "ignore" : "pipe", "pipe", "pipe"], maxBuffer: 64 << 20 });
}
function git(cwd2, ...args) {
  return gitOutput(cwd2, args).trim();
}
function tryGit(cwd2, ...args) {
  try {
    return git(cwd2, ...args);
  } catch {
    return void 0;
  }
}
var repoRoot = (cwd2) => tryGit(cwd2, "rev-parse", "--show-toplevel") ?? cwd2;
var stateDir = (cwd2) => resolve2(cwd2, git(cwd2, "rev-parse", "--git-common-dir"), "pushfuse");
function defaultBranch(cwd2, remote = "origin") {
  const head = tryGit(cwd2, "symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`);
  if (head) return head.slice(remote.length + 1);
  for (const name2 of ["main", "master"]) if (tryGit(cwd2, "rev-parse", "--verify", "-q", `refs/remotes/${remote}/${name2}`)) return name2;
  for (const name2 of ["main", "master"]) if (tryGit(cwd2, "rev-parse", "--verify", "-q", `refs/heads/${name2}`)) return name2;
  return "main";
}
function changedFiles(cwd2, range) {
  try {
    const args = ["diff", "--no-ext-diff", "--name-only", "-z", range, "--"];
    const files = gitOutput(cwd2, args, { ...process.env, GIT_NO_LAZY_FETCH: "1" }).split("\0").filter(Boolean);
    return files.length <= 300 ? files : void 0;
  } catch {
    return void 0;
  }
}
function pushScenario(cwd2, remote, base, { branch, tag, from, to }) {
  const pullRequest = tag === void 0 && branch !== base;
  return {
    branch: branch ?? base,
    tag,
    defaultBranch: base,
    pullRequest,
    files: from ? changedFiles(cwd2, `${from}..${to}`) : void 0,
    prFiles: pullRequest ? changedFiles(cwd2, `refs/remotes/${remote}/${base}...${to}`) : void 0
  };
}
var MAX_COMMITS = 50;
function pushedCommits(cwd2, to, from) {
  const remoteTips = [...new Set((tryGit(cwd2, "for-each-ref", "--format=%(objectname)", "refs/remotes/") ?? "").split("\n").filter(Boolean))];
  const log = (known) => {
    let out;
    try {
      const args = ["log", "-z", "--no-show-signature", `--max-count=${MAX_COMMITS}`, "--format=%ae%n%B", "--stdin", to, "--"];
      out = gitOutput(cwd2, args, { ...process.env, GIT_NO_LAZY_FETCH: "1" }, known.map((ref) => `^${ref}
`).join(""));
    } catch {
      return void 0;
    }
    return out.split("\0").filter(Boolean).map((record) => {
      const newline = record.indexOf("\n");
      return newline < 0 ? { authorEmail: record } : { authorEmail: record.slice(0, newline), message: record.slice(newline + 1) };
    });
  };
  return (from ? log([from, ...remoteTips]) : void 0) ?? (remoteTips.length > 0 ? log(remoteTips) : void 0) ?? [];
}
function parseSlug(url) {
  return /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1];
}
var originSlug = (cwd2) => parseSlug(tryGit(cwd2, "remote", "get-url", "origin") ?? "");

// src/github.ts
import { execFileSync as execFileSync2 } from "node:child_process";

// packages/core/src/billing.ts
var minutesBetween = (from, to) => (to - Date.parse(from)) / 6e4;
function billJob(job, publicRepo, now) {
  if (!job.started_at || job.conclusion === "skipped" || job.status === "queued" || job.labels.length === 0) return { minutes: 0, usd: 0 };
  const runner = priceRunner(job.labels);
  const end = job.completed_at ? Date.parse(job.completed_at) : now;
  const minutes = billedMinutes(Math.max(minutesBetween(job.started_at, end), 1 / 60));
  return { minutes: runner.selfHosted ? 0 : minutes, usd: publicRepo && runner.standard ? 0 : minutes * runner.usdPerMinute };
}

// src/github.ts
var GitHubError = class extends Error {
  status;
  kind;
  /** When GitHub said to try again, in milliseconds since 1970. */
  retryAt;
  /** The token scopes GitHub says it accepts for this request, when it refused one. */
  scopes;
  constructor(status, message, more = {}) {
    super(message);
    this.status = status;
    this.kind = more.kind ?? kindOf(status);
    this.retryAt = more.retryAt;
    this.scopes = more.scopes;
  }
};
var kindOf = (status) => status === 401 || status === 403 ? "forbidden" : status === 404 ? "not-found" : status === 429 ? "rate-limited" : "unavailable";
var TIMEOUT = 2e4;
var RETRY_DELAY = 1e3;
var MAX_RETRY_WAIT = 1e4;
var SECONDARY_WAIT = 6e4;
var MAX_RUN_PAGES = 10;
var sleep = (ms) => new Promise((done) => setTimeout(done, ms));
var clock = (ms) => `${new Date(ms).toISOString().slice(11, 16)} UTC`;
function wholeNumber(header) {
  return header !== null && /^\d+$/.test(header.trim()) ? Number(header) : void 0;
}
async function messageOf(res) {
  try {
    const body = await res.json();
    return typeof body.message === "string" ? body.message.slice(0, 300) : "";
  } catch {
    return "";
  }
}
function findToken(env) {
  if (env.GITHUB_TOKEN || env.GH_TOKEN) return env.GITHUB_TOKEN || env.GH_TOKEN;
  try {
    return execFileSync2("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || void 0;
  } catch {
    return void 0;
  }
}
var GitHub = class {
  slug;
  token;
  base;
  remaining = Infinity;
  reset;
  /** Requests left for this token, as GitHub last said. Never more than the last answer, minus what was used since. */
  get rateLimitRemaining() {
    return this.remaining;
  }
  /** When the rate limit starts again, in milliseconds since 1970, once GitHub has said. */
  get rateLimitReset() {
    return this.reset;
  }
  constructor(slug, token, base = process.env.GITHUB_API_URL ?? "https://api.github.com") {
    this.slug = slug;
    this.token = token;
    this.base = base.replace(/\/$/, "");
  }
  /**
   * One request, tried a second time after a server error, a dropped connection or a short secondary rate limit.
   * Anything else that is not a success throws a GitHubError that says what kind of failure it was.
   * `path` is below this repository, or below the API root when `root` is set.
   */
  async request(path, init = {}) {
    const route = init.root ? path : `/repos/${this.slug}${path}`;
    const where = (init.root ? path.slice(1) : `${this.slug}${path}`).replace(/\?.*/, "");
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await fetch(`${this.base}${route}`, {
          method: init.method ?? "GET",
          headers: {
            accept: init.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
            "user-agent": "pushfuse",
            "x-github-api-version": "2022-11-28",
            ...this.token ? { authorization: `Bearer ${this.token}` } : {}
          },
          signal: AbortSignal.timeout(TIMEOUT)
        });
      } catch (e) {
        if (attempt === 1) {
          await sleep(RETRY_DELAY);
          continue;
        }
        const why = e.name === "TimeoutError" ? `no answer in ${TIMEOUT / 1e3} seconds` : e.message;
        throw new GitHubError(0, `Could not reach GitHub for ${where}: ${why}`, { kind: "unavailable" });
      }
      this.track(res.headers);
      if (res.ok) return res;
      const { error, retryIn } = await this.failure(res, where, !init.root);
      if (attempt === 1 && retryIn !== void 0) {
        await sleep(retryIn);
        continue;
      }
      throw error;
    }
  }
  track(headers) {
    const left = wholeNumber(headers.get("x-ratelimit-remaining"));
    this.remaining = Math.min(this.remaining - 1, left ?? Infinity);
    const reset = wholeNumber(headers.get("x-ratelimit-reset"));
    if (reset !== void 0) this.reset = reset * 1e3;
  }
  /** Tell a used-up rate limit from a missing permission. GitHub answers 403 or 429 for both. */
  async failure(res, where, inRepo) {
    const { status } = res;
    let message = "";
    if (status === 403 || status === 429) message = await messageOf(res);
    else await res.body?.cancel();
    const retryAfter = wholeNumber(res.headers.get("retry-after"));
    const primary = (status === 403 || status === 429) && wholeNumber(res.headers.get("x-ratelimit-remaining")) === 0;
    const secondary = !primary && (status === 429 || status === 403 && (retryAfter !== void 0 || /rate limit/i.test(message)));
    const prefix = `GitHub answered ${status} for ${where}`;
    if (primary || secondary) {
      const now = Date.now();
      const retryAt = retryAfter !== void 0 ? now + retryAfter * 1e3 : primary ? this.reset : now + SECONDARY_WAIT;
      const until = retryAt === void 0 ? "" : ` until ${clock(retryAt)}`;
      const what = primary ? `the API rate limit for this token is used up${until}` : `a secondary rate limit is in force${until}`;
      const error = new GitHubError(status, `${prefix}: ${what}`, { kind: "rate-limited", retryAt });
      const wait = secondary && retryAfter !== void 0 ? retryAfter * 1e3 : void 0;
      return { error, retryIn: wait !== void 0 && wait <= MAX_RETRY_WAIT ? wait : void 0 };
    }
    const scopes = res.headers.get("x-accepted-oauth-scopes")?.trim() || void 0;
    if (status === 401) return { error: new GitHubError(status, `${prefix}: the token was not accepted`, { scopes }) };
    if (status === 403 || status === 404) {
      const said = message ? `: ${message.replace(/\.?$/, ".")}` : ".";
      const hint = inRepo ? " Check that the token can read this repository." : "";
      return { error: new GitHubError(status, `${prefix}${said}${hint}`, { scopes }) };
    }
    return { error: new GitHubError(status, prefix), retryIn: status >= 500 ? RETRY_DELAY : void 0 };
  }
  async json(path, root = false) {
    return (await this.request(path, { root })).json();
  }
  /** Who owns the repository, which is the account GitHub bills, and whether it is public. */
  async repository() {
    const repo = await this.json("");
    const login = repo.owner?.login ?? this.slug.split("/")[0];
    return { publicRepo: !repo.private, owner: { login, organization: repo.owner?.type === "Organization" } };
  }
  async isPublic() {
    return (await this.repository()).publicRepo;
  }
  /**
   * GitHub's billing usage report for one month of an account: a row for each day, product, SKU and repository.
   * Only an owner or billing manager may read it, with a classic token. The rows are returned as GitHub sent them.
   */
  async billingUsage(account, year, month) {
    const kind = account.organization ? "organizations" : "users";
    return this.json(`/${kind}/${encodeURIComponent(account.login)}/settings/billing/usage?year=${year}&month=${month}`, true);
  }
  /** Newest first. GitHub returns at most 1,000 runs for one search. */
  async runsSince(since, filter = {}) {
    const query = new URLSearchParams({ per_page: "100", created: `>=${since.toISOString().slice(0, 19)}Z` });
    if (filter.branch) query.set("branch", filter.branch);
    const byId = /* @__PURE__ */ new Map();
    for (let page = 1; page <= MAX_RUN_PAGES; page++) {
      query.set("page", String(page));
      const { workflow_runs: runs } = await this.json(`/actions/runs?${query}`);
      for (const run of runs) if (!byId.has(run.id)) byId.set(run.id, run);
      if (runs.length < 100) return { runs: [...byId.values()], truncated: false };
    }
    return { runs: [...byId.values()], truncated: true };
  }
  /**
   * Every run that has not finished. GitHub's status filter lags: a run on its way from queued to running can be
   * missing from both lists. So look at the newest runs without a filter too, and trust what that says.
   */
  async activeRuns() {
    const page = async (query) => (await this.json(`/actions/runs?per_page=100${query}`)).workflow_runs;
    const lists = await Promise.all([
      ...["queued", "in_progress", "waiting", "pending", "requested"].map((status) => page(`&status=${status}`)),
      ...[3, 2, 1].map((n) => page(`&page=${n}`))
    ]);
    const byId = new Map(lists.flat().map((run) => [run.id, run]));
    return [...byId.values()].filter((run) => run.status !== "completed").sort((a, b) => b.id - a.id);
  }
  /** Include every attempt, because re-runs are billed too. */
  async jobPage(runId, page) {
    const { jobs, total_count } = await this.json(
      `/actions/runs/${runId}/jobs?filter=all&per_page=100&page=${page}`
    );
    return { jobs, more: jobs.length === 100 && (total_count === void 0 || page * 100 < total_count) };
  }
  async jobs(runId) {
    const out = [];
    for (let page = 1; page <= 10; page++) {
      const { jobs, more } = await this.jobPage(runId, page);
      out.push(...jobs);
      if (!more) break;
    }
    return out;
  }
  async cancel(runId) {
    try {
      await (await this.request(`/actions/runs/${runId}/cancel`, { method: "POST" })).body?.cancel();
    } catch (e) {
      if (!(e instanceof GitHubError && e.status === 409)) throw e;
    }
  }
  async labels(issue) {
    return (await this.json(`/issues/${issue}/labels?per_page=100`)).map((l) => l.name);
  }
  /** Oldest first, or undefined when there are more than we read, because then the newest are missing. */
  async issueEvents(issue, maxPages = 10) {
    const out = [];
    for (let page = 1; page <= maxPages; page++) {
      const events = await this.json(`/issues/${issue}/events?per_page=100&page=${page}`);
      out.push(...events);
      if (events.length < 100) return out;
    }
    return void 0;
  }
  /** "admin", "write", "read" or "none". GitHub reports the maintain role as "write" and triage as "read". */
  async permission(login) {
    return (await this.json(`/collaborators/${encodeURIComponent(login)}/permission`)).permission;
  }
  /**
   * What a folder holds at a commit, or on the default branch without one. Folders carry the SHA of their whole
   * tree, so two equal answers mean every file below is the same. Empty when there is no such folder.
   */
  async folderId(path, ref) {
    try {
      const entries = await this.json(
        `/contents/${path}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`
      );
      return Array.isArray(entries) ? entries.map((e) => `${e.type} ${e.path} ${e.sha}`).sort().join("\n") : entries.sha;
    } catch (e) {
      if (e instanceof GitHubError && e.kind === "not-found") return "";
      throw e;
    }
  }
  /** A file on the default branch, or undefined when there is none. */
  async file(path) {
    try {
      return await (await this.request(`/contents/${path}`, { raw: true })).text();
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return void 0;
      throw e;
    }
  }
};
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]);
    })
  );
  return out;
}
function learnDurations(runs) {
  const out = {};
  for (const { run, jobs } of runs) {
    for (const j of jobs) {
      if (!j.started_at || !j.completed_at || j.conclusion !== "success" && j.conclusion !== "failure") continue;
      const minutes = Math.max(0, minutesBetween(j.started_at, Date.parse(j.completed_at)));
      const key = `${run.path.split("@")[0]}::${plainName(j.name)}`;
      const d = out[key] ??= { average: 0, longest: 0, runs: 0 };
      d.average = (d.average * d.runs + minutes) / (d.runs + 1);
      d.longest = Math.max(d.longest, minutes);
      d.runs++;
    }
  }
  return out;
}

// src/guard.ts
var ACTION = "rajak73/pushfuse";
var JOB = "fuse";
var usesPushfuse = (wf) => Object.values(wf.jobs).some(
  (j) => Array.isArray(j.steps) && j.steps.some((s) => String(s?.uses ?? "").startsWith(`${ACTION}@`))
);
var EMPTY_NEEDS = /^(\s*needs\s*:\s*)\[\s*\]/;
function waitForFuse(layout, map, job) {
  if (!map) return "is written on one line";
  if (job.needs === void 0) {
    const at2 = layout.keyAt(map, "runs-on") ?? layout.keyAt(map, "uses");
    return at2 ? { line: at2.line, added: [`${at2.indent}needs: ${JOB}`] } : "is written on one line";
  }
  const at = layout.keyAt(map, "needs");
  const old = at && at.line === at.endLine ? (layout.lines[at.line - 1] ?? "").replace(/\r$/, "") : "";
  if (!at || !EMPTY_NEEDS.test(old)) return "has an empty needs: that we can not rewrite";
  return { line: at.line, removed: [old], added: [old.replace(EMPTY_NEEDS, `$1${JOB}`)] };
}
function guardWorkflow(wf) {
  const { path, text: text2 } = wf;
  const notes = [];
  const none2 = { path, text: text2, edits: [], notes };
  if (!startsOnBranches(wf.on) || usesPushfuse(wf)) return none2;
  if (normaliseOn(wf.on).workflow_call !== void 0) {
    notes.push("other workflows call this one, so put the fuse in the callers");
    return none2;
  }
  const layout = new Layout(text2);
  if (!layout.jobsLine || JOB in wf.jobs) {
    notes.push(layout.jobsLine ? `it already has a job named "${JOB}", so add pushfuse by hand` : "it is written on one line, so add pushfuse by hand");
    return none2;
  }
  const edits = [];
  const waiting = /* @__PURE__ */ new Set();
  for (const { id, map } of layout.jobs) {
    const job = wf.jobs[id];
    if (!job) continue;
    if (runsAfterFailure(job)) {
      notes.push(`job "${id}" runs even when an earlier job fails, so a blown fuse does not stop it`);
    }
    if (needsOf(job).length > 0) continue;
    const edit = waitForFuse(layout, map, job);
    if (typeof edit === "string") {
      notes.push(`job "${id}" ${edit}, so add "needs: ${JOB}" by hand`);
      continue;
    }
    waiting.add(id);
    edits.push({ ...edit, why: `job "${id}" waits for the fuse` });
  }
  if (edits.length === 0) return none2;
  const outer = " ".repeat(layout.jobIndent);
  const inner = [
    `${JOB}:`,
    "  runs-on: ubuntu-slim",
    "  timeout-minutes: 3",
    "  permissions:",
    "    actions: read",
    "    contents: read",
    "    pull-requests: read",
    "  steps:",
    `    - uses: ${ACTION}@v1`
  ];
  edits.unshift({
    line: layout.jobsLine + 1,
    added: [...inner.map((l) => outer + l), ""],
    why: "checks the limits first, for $0.002 a run"
  });
  const undo = (id, job) => {
    if (id === JOB) return void 0;
    if (!waiting.has(id) || job.needs !== JOB) return job;
    const before = wf.jobs[id]?.needs;
    return before === void 0 ? without(job, "needs") : { ...job, needs: before };
  };
  const guarded = applyEdits(wf, edits, undo);
  return { path, text: guarded, edits, notes };
}
var guardRepo = (repo) => repo.workflows.map((wf) => editSafely(wf, () => guardWorkflow(wf)));

// src/hook.ts
import { chmodSync, copyFileSync, existsSync as existsSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync4, realpathSync, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname, isAbsolute, join as join4, relative, resolve as resolve3 } from "node:path";

// src/ledger.ts
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync as readFileSync2, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join as join2 } from "node:path";
var HOUR = 36e5;
var DAY = 24 * HOUR;
var TAGS = "(tags)";
var KEEP = 7 * DAY;
var STALE_LOCK = 1e4;
var Ledger = class {
  dir;
  /** A lock older than this belongs to a push check that died, and may be taken over. */
  staleLock;
  constructor(dir, options = {}) {
    this.dir = dir;
    this.staleLock = options.staleLockMs ?? STALE_LOCK;
  }
  read() {
    let text2;
    try {
      text2 = readFileSync2(join2(this.dir, "ledger.jsonl"), "utf8");
    } catch {
      return [];
    }
    return text2.split("\n").flatMap((line) => {
      try {
        return line ? [JSON.parse(line)] : [];
      } catch {
        return [];
      }
    });
  }
  append(entry) {
    const entries = [...this.read().filter((e) => e.at > entry.at - KEEP), entry];
    const path = join2(this.dir, "ledger.jsonl");
    const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(tmp, entries.map((e) => `${JSON.stringify(e)}
`).join(""));
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  /** Pushes that count towards the limits: the last 24 hours, starting again after a reset. */
  recent(now) {
    const entries = this.read();
    const reset = Math.max(0, ...entries.filter((e) => e.type === "reset").map((e) => e.at));
    return entries.filter((e) => e.type === "push" && e.at > now - DAY && e.at > reset);
  }
  /**
   * Run `fn` while no other push from this clone is being checked. The lock file holds a token of its own,
   * so a check only ever removes the lock it took. Taking over a stale lock needs a second lock first, so
   * two waiters can never both decide it is stale and remove the lock one of them has just taken.
   */
  async locked(fn) {
    mkdirSync(this.dir, { recursive: true });
    const lock = join2(this.dir, "lock");
    const token = `${process.pid} ${randomUUID()}`;
    while (!create(lock, token)) {
      this.breakIfStale(lock);
      await new Promise((r) => setTimeout(r, 25));
    }
    try {
      return fn();
    } finally {
      if (contents(lock) === token) rmSync(lock, { force: true });
    }
  }
  breakIfStale(lock) {
    const breaker = `${lock}.break`;
    if (!create(breaker, String(process.pid))) {
      if (age(breaker) > this.staleLock) rmSync(breaker, { force: true });
      return;
    }
    try {
      if (age(lock) > this.staleLock) rmSync(lock, { force: true });
    } finally {
      rmSync(breaker, { force: true });
    }
  }
  durations() {
    const path = join2(this.dir, "durations.json");
    try {
      return existsSync(path) ? JSON.parse(readFileSync2(path, "utf8")) : {};
    } catch {
      return {};
    }
  }
  saveDurations(d) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join2(this.dir, "durations.json"), JSON.stringify(d, null, 1));
  }
};
var withinHour = (e, now) => e.at > now - HOUR;
var attributionOf = (e) => parseAttribution(e.agent, PUSH_EVIDENCE);
var OLDER_NAMES = /* @__PURE__ */ new Map([
  ["claude-code", "claude"],
  ["cursor", "cursor"],
  ["codex", "codex"],
  ["gemini-cli", "gemini"],
  ["opencode", "opencode"],
  ["agent", UNKNOWN]
]);
var olderAgent = (e) => OLDER_NAMES.get(e.by);
function create(path, content) {
  let fd;
  try {
    fd = openSync(path, "wx");
  } catch (e) {
    if (e.code === "EEXIST") return false;
    throw e;
  }
  try {
    writeFileSync(fd, content);
  } finally {
    closeSync(fd);
  }
  return true;
}
function contents(path) {
  try {
    return readFileSync2(path, "utf8");
  } catch {
    return void 0;
  }
}
function age(path) {
  try {
    return Date.now() - statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

// src/limits.ts
function passedLimit(u, limits) {
  if (u.branchPushesLastHour > limits.pushesPerHour) {
    return { scope: "branch", reason: `this would be push ${u.branchPushesLastHour} to the branch in an hour, and the limit is ${limits.pushesPerHour}` };
  }
  if (u.branchUsd > limits.usdPerBranchPerDay) {
    return { scope: "branch", reason: `this branch would reach ${usd(u.branchUsd)} in 24 hours, and the limit is ${usd(limits.usdPerBranchPerDay)}` };
  }
  if (u.repoUsd > limits.usdPerDay) {
    return { scope: "repo", reason: `this repository would reach ${usd(u.repoUsd)} in 24 hours, and the limit is ${usd(limits.usdPerDay)}` };
  }
  return void 0;
}
var overLimit = (u, limits) => passedLimit(u, limits)?.reason;

// src/repo.ts
import { readFileSync as readFileSync3, readdirSync } from "node:fs";
import { join as join3 } from "node:path";
function loadRepo(root) {
  let names;
  try {
    names = readdirSync(join3(root, ".github", "workflows")).filter((n) => /\.ya?ml$/.test(n)).sort();
  } catch {
    names = [];
  }
  return parseRepo(names.map((name2) => ({ path: `.github/workflows/${name2}`, text: readFileSync3(join3(root, ".github", "workflows", name2), "utf8") })));
}

// src/hook.ts
var MARK = "# installed by pushfuse";
var ZERO = /^0+$/;
var SKIP_CI = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|^skip-checks:\s*true$/im;
function shellAgent(env) {
  const shell = attributeFacts({ env });
  return shell.evidence.length > 0 ? shell : void 0;
}
function hookPath(cwd2) {
  return resolve3(cwd2, git(cwd2, "rev-parse", "--git-path", "hooks"), "pre-push");
}
var BUNDLE = '"$(git rev-parse --git-common-dir)/pushfuse/pushfuse.mjs"';
var HOOK = `#!/bin/sh
${MARK}
fuse=${BUNDLE}
[ -f "$fuse" ] || exit 0
if ! command -v node >/dev/null 2>&1; then
  echo "pushfuse: could not find node, so this push was not checked" >&2
  exit 0
fi
exec node "$fuse" pre-push "$@"
`;
var LINE = `fuse=${BUNDLE}; [ ! -f "$fuse" ] || node "$fuse" pre-push "$@" || exit 1`;
function realish(path) {
  let dir = dirname(path);
  while (!existsSync2(dir) && dirname(dir) !== dir) dir = dirname(dir);
  return join4(realpathSync(dir), relative(dir, path));
}
var inside = (dir, path) => !relative(dir, path).startsWith("..") && !isAbsolute(relative(dir, path));
function arm(cwd2, bundle) {
  const dir = stateDir(cwd2);
  mkdirSync2(dir, { recursive: true });
  const copy = join4(dir, "pushfuse.mjs");
  if (resolve3(bundle) !== copy) copyFileSync(bundle, copy);
  const path = hookPath(cwd2);
  const shared = !inside(realpathSync(dirname(dir)), realish(path)) && !inside(realpathSync(repoRoot(cwd2)), realish(path));
  if (shared || existsSync2(path) && !readFileSync4(path, "utf8").includes(MARK)) {
    return { ok: false, path: path.replace(/([\\/]\.husky)[\\/]_(?=[\\/])/, "$1"), line: LINE, shared };
  }
  mkdirSync2(dirname(path), { recursive: true });
  writeFileSync2(path, HOOK);
  chmodSync(path, 493);
  return { ok: true, path };
}
function disarm(cwd2) {
  const path = hookPath(cwd2);
  if (!existsSync2(path) || !readFileSync4(path, "utf8").includes(MARK)) return false;
  rmSync2(path);
  return true;
}
var MAX_TAGS = 3;
function parseRefs(stdin) {
  const refs = stdin.split("\n").flatMap((line) => {
    const [, localSha, ref, remoteSha] = line.trim().split(/\s+/);
    if (!localSha || !ref || !remoteSha || ZERO.test(localSha)) return [];
    const [, kind, name2] = /^refs\/(heads|tags)\/(.+)$/.exec(ref) ?? [];
    return name2 ? [{ localSha, ref, [kind === "tags" ? "tag" : "branch"]: name2, remoteSha }] : [];
  });
  return refs.filter((r) => r.tag !== void 0).length > MAX_TAGS ? refs.filter((r) => r.tag === void 0) : refs;
}
async function checkPush({ cwd: cwd2, remote, stdin, env, now = Date.now() }) {
  const root = repoRoot(cwd2);
  const config = loadConfig(root);
  const shell = shellAgent(env);
  const refs = parseRefs(stdin);
  if (refs.length === 0 || config.onlyAgents && !shell) return { allowed: true, message: "" };
  const repo = loadRepo(root);
  const base = defaultBranch(cwd2, remote);
  const ledger2 = new Ledger(stateDir(cwd2));
  const durations = ledger2.durations();
  const cost = { publicRepo: config.publicRepo, assumeMinutes: config.assumeMinutes, durations };
  const planned = refs.map((ref) => {
    const from = ZERO.test(ref.remoteSha) ? void 0 : ref.remoteSha;
    const entry = { type: "push", at: now, branch: ref.branch ?? TAGS, ref: ref.ref, sha: ref.localSha, prices: PRICE_LIST.version };
    const agent = () => attributeFacts({ env, branch: ref.branch, commits: pushedCommits(cwd2, ref.localSha, from) });
    if (SKIP_CI.test(tryGit(cwd2, "log", "-1", "--format=%B", ref.localSha) ?? "")) return { ...entry, usd: 0, jobs: 0, agent };
    const scenario = pushScenario(cwd2, remote, base, { branch: ref.branch, tag: ref.tag, from, to: ref.localSha });
    const jobs = jobsForPush(repo, scenario, { repository: originSlug(cwd2), publicRepo: config.publicRepo });
    return { ...entry, usd: expectedCost(jobs, cost), jobs: jobs.length, agent };
  });
  return ledger2.locked(() => {
    const past = ledger2.recent(now);
    const counted = planned.filter((p) => p.jobs > 0 && !past.some((e) => e.sha === p.sha && e.ref === p.ref));
    const spent = past.reduce((s, e) => s + e.usd, 0);
    let repoUsd = spent;
    for (const [i, p] of counted.entries()) {
      const branch = [...past, ...counted.slice(0, i)].filter((e) => e.branch === p.branch);
      repoUsd += p.usd;
      const reason = overLimit(
        {
          branchPushesLastHour: branch.filter((e) => withinHour(e, now)).length + 1,
          branchUsd: branch.reduce((s, e) => s + e.usd, 0) + p.usd,
          repoUsd
        },
        config.limits
      );
      if (reason) return { allowed: false, message: blownMessage(p, reason, shell !== void 0) };
    }
    for (const { agent, ...p } of counted) {
      const a = agent();
      ledger2.append({ ...p, agent: a, by: a.agent ?? UNKNOWN });
    }
    const jobs = planned.reduce((s, p) => s + p.jobs, 0);
    const price = planned.reduce((s, p) => s + p.usd, 0);
    const message = jobs === 0 ? "pushfuse: this push starts no CI jobs." : `pushfuse: this push starts ${jobs} CI job${jobs === 1 ? "" : "s"}, about ${usd(price)}. Last 24 hours: ${usd(repoUsd)} of ${usd(config.limits.usdPerDay)}, estimated.`;
    return { allowed: true, message };
  });
}
function blownMessage(p, reason, toAgent) {
  return [
    `pushfuse: push to "${p.ref.replace(/^refs\/(heads|tags)\//, "")}" stopped, because ${reason}.`,
    `This push would start ${p.jobs} CI job${p.jobs === 1 ? "" : "s"}, about ${usd(p.usd)}.`,
    sourceNote("estimated"),
    "",
    "What to do instead:",
    "  1. Keep committing locally. Nothing is lost.",
    "  2. Run the tests on this machine, and push once when they pass.",
    toAgent ? '  3. If the push is needed now, stop and ask the person you work for. Only they should run "pushfuse reset".' : '  3. If the push is needed now, run "npx github:rajak73/pushfuse reset" and push again.'
  ].join("\n");
}

// src/reconcile.ts
var DAY2 = 864e5;
var MAX_RECONCILE_DAYS = 31;
var LONGEST_JOB_MS = 6 * 36e5;
var dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
function lastFullDays(count2, now) {
  const today = Math.floor(now / DAY2) * DAY2;
  return { days: Array.from({ length: count2 }, (_, i) => dayOf(today - (count2 - i) * DAY2)), since: today - count2 * DAY2 };
}
function monthsOf(period) {
  const months = new Set(period.days.map((d) => d.slice(0, 7)));
  return [...months].map((m) => ({ year: Number(m.slice(0, 4)), month: Number(m.slice(5, 7)) }));
}
var isText = (v) => typeof v === "string";
var isAmount = (v) => typeof v === "number" && Number.isFinite(v);
function readUsage(body) {
  const items = body?.usageItems;
  if (!Array.isArray(items)) throw new Error("GitHub's billing report has no usageItems list, so pushfuse cannot read it");
  const rows = [];
  let unreadable = 0;
  for (const item of items) {
    const { date, product, sku, quantity, unitType, grossAmount, netAmount, repositoryName } = item ?? {};
    const day = isText(date) ? /^\d{4}-\d{2}-\d{2}/.exec(date)?.[0] : void 0;
    const ok = day && isText(product) && isText(sku) && isText(unitType) && isAmount(quantity) && isAmount(grossAmount) && isAmount(netAmount);
    if (!ok || repositoryName !== void 0 && repositoryName !== null && !isText(repositoryName)) {
      unreadable++;
      continue;
    }
    rows.push({ day, product, sku, quantity, unitType, gross: grossAmount, net: netAmount, repository: repositoryName ?? "" });
  }
  return { rows, unreadable };
}
var none = () => ({ minutes: 0, gross: 0, net: 0 });
var isActions = (r) => r.product.toLowerCase() === "actions";
var isMinutes = (r) => /minute/i.test(r.unitType);
function reconcile(history2, usage, o) {
  const lines = new Map(o.period.days.map((day) => [day, { day, measured: { minutes: 0, usd: 0 }, invoiced: none() }]));
  const guessed = /* @__PURE__ */ new Set();
  for (const { jobs } of history2) {
    for (const job of jobs) {
      if (!job.completed_at) continue;
      const finished = Date.parse(job.completed_at);
      const line = lines.get(dayOf(finished));
      if (!line) continue;
      const bill = billJob(job, o.publicRepo, finished);
      line.measured.minutes += bill.minutes;
      line.measured.usd += bill.usd;
      if (bill.minutes > 0 && priceRunner(job.labels).guessed) guessed.add(job.labels.join(", "));
    }
  }
  const slug = o.repository.toLowerCase();
  const name2 = slug.split("/")[1];
  const mine = (r) => {
    const n = r.repository.toLowerCase();
    return n === slug || n === name2;
  };
  const other = { gross: 0, net: 0 };
  const accountMinutes = none();
  const actions = usage.rows.filter((r) => isActions(r) && lines.has(r.day));
  for (const r of actions) {
    if (isMinutes(r)) {
      accountMinutes.minutes += r.quantity;
      accountMinutes.gross += r.gross;
      accountMinutes.net += r.net;
    }
    if (!mine(r)) continue;
    if (!isMinutes(r)) {
      other.gross += r.gross;
      other.net += r.net;
      continue;
    }
    const { invoiced } = lines.get(r.day);
    invoiced.minutes += r.quantity;
    invoiced.gross += r.gross;
    invoiced.net += r.net;
  }
  const days = [...lines.values()];
  const total2 = { measured: { minutes: 0, usd: 0 }, invoiced: none() };
  for (const { measured, invoiced } of days) {
    total2.measured.minutes += measured.minutes;
    total2.measured.usd += measured.usd;
    total2.invoiced.minutes += invoiced.minutes;
    total2.invoiced.gross += invoiced.gross;
    total2.invoiced.net += invoiced.net;
  }
  return {
    repository: o.repository,
    account: o.account,
    days,
    total: total2,
    other,
    accountMinutes,
    byRepository: usage.rows.some((r) => isActions(r) && r.repository !== ""),
    unreadable: usage.unreadable,
    guessed: [...guessed].sort()
  };
}

// src/remote.ts
var RemoteError = class extends Error {
};
function readSlug(text2) {
  const path = text2.trim().replace(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)/i, "");
  const slug = path.split(/[?#]/)[0].split("/").slice(0, 2).join("/").replace(/\.git$/, "");
  return /^[\w-]+\/[\w.-]+$/.test(slug) ? slug : void 0;
}
var API = "https://api.github.com";
var OWN = /^\.github\/workflows\/[^/]+\.ya?ml$/;
var MAX_DEPTH = 10;
async function get(url, o, accept) {
  const headers = o.token ? { accept, authorization: `Bearer ${o.token}` } : { accept };
  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(2e4) });
  } catch {
    throw new RemoteError("could not reach GitHub. Check your connection and try again.");
  }
  if (res.ok || res.status === 404) return res;
  await res.body?.cancel();
  if (res.headers.get("x-ratelimit-remaining") === "0") {
    const wait = Math.ceil((Number(res.headers.get("x-ratelimit-reset")) * 1e3 - Date.now()) / 6e4);
    throw new RemoteError(`GitHub allows ${res.headers.get("x-ratelimit-limit")} lookups an hour from one place, and they are used up. Try again in ${wait > 1 ? `${wait} minutes` : "a minute"}.`);
  }
  throw new RemoteError(`GitHub answered with an error (${res.status}). Try again later.`);
}
async function fetchRepo(asked, o = {}) {
  const api = (path) => get(`${o.api ?? API}/repos/${asked}${path}`, o, "application/vnd.github+json");
  const list2 = async () => {
    const all = [];
    for (let page = 1; ; page++) {
      const res = await api(`/actions/workflows?per_page=100&page=${page}`);
      if (res.status === 404) throw new RemoteError(`GitHub does not show us a repository called ${asked}. It may be private, or spelled differently.`);
      const { workflows, total_count: total2 } = await res.json();
      all.push(...workflows);
      if (workflows.length === 0 || all.length >= total2) return all;
    }
  };
  const [listed, info] = await Promise.all([list2(), o.token ? api("").then((r) => r.json()) : void 0]);
  const own = listed.filter((w) => OWN.test(w.path));
  const [, slug = asked, defaultBranch2 = "main"] = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/blob\/(.+)\/\.github\/workflows\/[^/]+$/.exec(own[0]?.html_url ?? "") ?? [];
  const active = own.filter((w) => w.state === "active").map((w) => w.path).sort();
  const reader = info?.private || (o.api ?? API) !== API ? o : {};
  const files = await Promise.all(active.map(async (path) => ({ path, text: await fetchFile(slug, path, "HEAD", reader) })));
  const repo = parseRepo(files.filter((f) => f.text !== void 0));
  repo.called = await fetchCalled(repo, reader);
  return { slug, defaultBranch: defaultBranch2, publicRepo: !info?.private, repo, disabled: own.filter((w) => w.state !== "active").map((w) => w.path) };
}
async function fetchFile(slug, path, ref, o) {
  const file = path.split("/").map(encodeURIComponent).join("/");
  const url = o.token ? `${o.api ?? API}/repos/${slug}/contents/${file}?ref=${encodeURIComponent(ref)}` : `https://raw.githubusercontent.com/${slug}/${ref.split("/").map(encodeURIComponent).join("/")}/${file}`;
  const res = await get(url, o, "application/vnd.github.raw+json");
  return res.ok ? res.text() : void 0;
}
async function fetchCalled(repo, o) {
  const found = /* @__PURE__ */ new Map();
  const read = async (uses) => {
    const [, slug, path, ref] = /^([\w-]+\/[\w.-]+)\/(\.github\/workflows\/[^/@]+)@(.+)$/.exec(uses) ?? [];
    try {
      const text2 = slug && await fetchFile(slug, path, ref, o);
      return text2 ? parseWorkflow(uses, text2) : void 0;
    } catch {
      return void 0;
    }
  };
  let level = repo.workflows;
  for (let depth = 1; depth < MAX_DEPTH && level.length > 0; depth++) {
    const uses = level.flatMap((wf) => Object.values(wf.jobs).flatMap((job) => typeof job.uses === "string" ? [calledPath(wf.path, job.uses)] : []));
    const fresh = [...new Set(uses)].filter((u) => !u.startsWith(".github/") && !found.has(u));
    level = [];
    for (const [i, wf] of (await Promise.all(fresh.map(read))).entries()) {
      found.set(fresh[i], wf);
      if (wf) level.push(wf);
    }
  }
  return [...found.values()].filter((wf) => wf !== void 0);
}

// src/report.ts
async function fetchHistory(gh, since, maxRuns = 1e3) {
  const runs = (await gh.runsSince(since)).runs.slice(0, maxRuns);
  return mapLimit(runs, 10, async (run) => ({ run, jobs: await gh.jobs(run.id) }));
}
var runAttribution = (run) => attributeFacts({
  actor: run.actor?.login,
  triggeringActor: run.triggering_actor?.login,
  branch: run.head_branch,
  commits: run.head_commit ? [{ authorEmail: run.head_commit.author?.email, message: run.head_commit.message }] : []
});
var branchKey = (r) => `${r.head_repository?.full_name ?? ""}:${r.head_branch ?? ""}`;
function replacements(history2) {
  const replacedAt = /* @__PURE__ */ new Map();
  const newest = /* @__PURE__ */ new Map();
  for (const { run } of [...history2].sort((a, b) => Date.parse(b.run.created_at) - Date.parse(a.run.created_at))) {
    const key = `${run.path}|${run.event}|${branchKey(run)}`;
    const later = newest.get(key);
    const at = Date.parse(run.created_at);
    const next = !later ? void 0 : later.sha === run.head_sha ? later.next : later.at;
    if (next !== void 0 && (run.event === "push" || run.event.startsWith("pull_request"))) replacedAt.set(run.id, next);
    newest.set(key, { sha: run.head_sha, at, next });
  }
  return replacedAt;
}
function jobCosts(history2, publicRepo, now) {
  const replacedAt = replacements(history2);
  return history2.flatMap(
    ({ run, jobs }) => jobs.map((job) => {
      const bill = billJob(job, publicRepo, now);
      const cut = replacedAt.get(run.id);
      if (cut === void 0 || bill.minutes === 0) return { run, job, bill, outdated: { minutes: 0, usd: 0 } };
      const wasted = Math.max(0, bill.minutes - billedMinutes((cut - Date.parse(job.started_at)) / 6e4));
      return { run, job, bill, outdated: { minutes: wasted, usd: bill.usd === 0 ? 0 : wasted * priceRunner(job.labels).usdPerMinute } };
    })
  );
}
function buildReport(history2, publicRepo, now) {
  const total2 = { minutes: 0, usd: 0 };
  const outdated = { minutes: 0, usd: 0 };
  const perRun = /* @__PURE__ */ new Map();
  for (const c of jobCosts(history2, publicRepo, now)) {
    const bill = perRun.get(c.run.id) ?? { minutes: 0, usd: 0 };
    perRun.set(c.run.id, { minutes: bill.minutes + c.bill.minutes, usd: bill.usd + c.bill.usd });
    total2.minutes += c.bill.minutes;
    total2.usd += c.bill.usd;
    outdated.minutes += c.outdated.minutes;
    outdated.usd += c.outdated.usd;
  }
  const groups = { branches: /* @__PURE__ */ new Map(), workflows: /* @__PURE__ */ new Map(), actors: /* @__PURE__ */ new Map() };
  const add = (map, name2, b) => {
    const line = map.get(name2) ?? { name: name2, runs: 0, minutes: 0, usd: 0 };
    map.set(name2, { name: name2, runs: line.runs + 1, minutes: line.minutes + b.minutes, usd: line.usd + b.usd });
  };
  const agents = /* @__PURE__ */ new Map();
  for (const { run } of history2) {
    const bill = perRun.get(run.id) ?? { minutes: 0, usd: 0 };
    add(groups.branches, run.head_branch ?? "(none)", bill);
    add(groups.workflows, run.name || run.path, bill);
    add(groups.actors, run.actor?.login ?? "(unknown)", bill);
    const a = runAttribution(run);
    const key = `${label(a)}\0${a.evidence.length > 0}`;
    const line = agents.get(key) ?? { name: label(a), agent: a.agent, confidence: a.confidence, evidence: [], runs: 0, minutes: 0, usd: 0 };
    const evidence = [.../* @__PURE__ */ new Set([...line.evidence, ...a.evidence.map((e) => e.kind)])];
    agents.set(key, { ...line, evidence, runs: line.runs + 1, minutes: line.minutes + bill.minutes, usd: line.usd + bill.usd });
  }
  const sorted = (m) => [...m.values()].sort((a, b) => b.usd - a.usd || b.minutes - a.minutes);
  return {
    runs: history2.length,
    total: total2,
    outdated,
    branches: sorted(groups.branches),
    workflows: sorted(groups.workflows),
    actors: sorted(groups.actors),
    agents: sorted(agents)
  };
}
var CSV_COLUMNS = [
  "started_at",
  "repository",
  "workflow",
  "workflow_path",
  "run_id",
  "run_attempt",
  "event",
  "branch",
  "head_repository",
  "actor",
  "job",
  "runner",
  "minutes",
  "usd",
  "outdated_minutes",
  "outdated_usd",
  "source",
  "prices",
  "agent",
  "agent_confidence",
  "agent_evidence"
];
function text(value) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
var amount = (n) => String(Number(n.toFixed(6)));
function reportCsv(costs, repository) {
  const { source, prices = "" } = basis("measured");
  const attributions = /* @__PURE__ */ new Map();
  const rows = costs.filter((c) => c.bill.minutes > 0).map(({ run, job, bill, outdated }) => {
    const agent = attributions.get(run.id) ?? runAttribution(run);
    attributions.set(run.id, agent);
    return [
      text(job.started_at ?? ""),
      text(repository),
      text(run.name || run.path),
      text(run.path),
      String(run.id),
      String(run.run_attempt ?? 1),
      text(run.event),
      text(run.head_branch ?? ""),
      text(run.head_repository?.full_name ?? ""),
      text(run.actor?.login ?? ""),
      text(job.name),
      text(job.labels.join(", ")),
      String(bill.minutes),
      amount(bill.usd),
      String(outdated.minutes),
      amount(outdated.usd),
      source,
      prices,
      text(agent.agent ?? UNKNOWN),
      agent.confidence,
      text(describe(agent))
    ].join(",");
  });
  return `${[CSV_COLUMNS.join(","), ...rows].join("\n")}
`;
}

// src/scan.ts
function countJobs(jobs) {
  const maybe = jobs.filter((j) => j.maybe).length;
  const open = jobs.some((j) => j.open);
  const about = maybe && open ? "about " : maybe ? "up to " : open ? "at least " : "";
  const notes = [];
  if (maybe) notes.push(`${maybe} of them may be skipped, depending on conditions that are only known at run time.`);
  if (open) notes.push("A script builds part of the list at run time, so there may be many more.");
  return { text: `${about}${jobs.length} job${jobs.length === 1 ? "" : "s"}`, notes };
}
function scan(repo, o) {
  const jobs = jobsForPush(repo, o.scenario, o);
  const cost = o.asPrivate ? { ...o, publicRepo: false } : o;
  const findings = [];
  const file = (path) => path.replace(/^\.github\/workflows\//, "");
  const hosted = jobs.filter((j) => !j.runner.selfHosted);
  const byJob = Map.groupBy(hosted, (j) => `${j.workflow}::${j.jobId}`);
  for (const group of byJob.values()) {
    const j = group[0];
    const where = `${file(j.workflow)} \u203A ${j.jobId}`;
    if (j.external) {
      findings.push({ rule: "other-repository", level: "info", where, problem: `runs a workflow from another repository (${j.runner.label}), so its cost is a guess`, fixable: false });
      continue;
    }
    if (!j.timeoutSet) {
      const machines = group.length === 1 ? "" : ` on each of ${group.length} machines`;
      findings.push({
        rule: "no-timeout",
        level: "high",
        where,
        problem: `no timeout-minutes, so a stuck job runs ${j.runner.defaultTimeout >= 60 ? `${j.runner.defaultTimeout / 60} hours` : `${j.runner.defaultTimeout} minutes`}${machines}`,
        usd: worstCost(group, cost),
        fixable: j.workflow.startsWith(".github/")
      });
    }
    if (j.open) {
      findings.push({ rule: "open-matrix", level: "info", where, problem: "builds its matrix at run time, so there may be many more of these jobs", fixable: false });
    }
    const macs = group.filter((g) => g.runner.macos);
    if (macs.length) {
      findings.push({ rule: "macos", level: "medium", where, problem: `uses macOS on every push, which costs 10 times as much as Linux`, usd: worstCost(macs, cost), fixable: false });
    }
    if (group.some((g) => g.runner.guessed)) {
      findings.push({ rule: "unknown-runner", level: "info", where, problem: `runner "${j.runner.label}" is not a name we know, so its price is a guess`, fixable: false });
    }
  }
  for (const [path, group] of Map.groupBy(jobs, (j) => j.startedBy)) {
    if (group.some((j) => !j.cancelledByNewerPush && !j.runner.selfHosted)) {
      findings.push({ rule: "old-runs", level: "high", where: file(path), problem: "old runs keep going after a newer push replaces them", fixable: true });
    }
    const jobsOf = (event) => group.filter((j) => j.event === event);
    const onPullRequest = new Set(jobsOf("pull_request").map((j) => j.fullName));
    const twice = jobsOf("push").filter((j) => onPullRequest.has(j.fullName));
    if (twice.length > 0) {
      findings.push({ rule: "runs-twice", level: "medium", where: file(path), problem: `push and pull_request both fire, so ${twice.length === jobsOf("push").length ? "every job runs" : "some jobs run"} twice`, usd: worstCost(twice, cost), fixable: false });
    }
  }
  for (const wf of repo.workflows) {
    const schedule = normaliseOn(wf.on).schedule ?? {};
    const crons = Object.values(schedule).map((s) => String(s?.cron ?? ""));
    const daily = crons.filter(Boolean).reduce((sum, c) => sum + runsPerDay(c), 0);
    if (daily > 24) findings.push({ rule: "schedule", level: "medium", where: file(wf.path), problem: `runs on a schedule up to ${daily} times a day`, fixable: false });
  }
  const rank = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => rank[a.level] - rank[b.level] || (b.usd ?? 0) - (a.usd ?? 0));
  return {
    jobs,
    perPush: { lowest: lowestCost(jobs, cost), expected: expectedCost(jobs, cost), worst: worstCost(jobs, cost) },
    agentDay: {
      pushes: o.pushes,
      gap: o.gap,
      expected: burstCost(jobs, o.pushes, o.gap, (j) => expectedMinutes(j, cost), cost),
      worst: burstCost(jobs, o.pushes, o.gap, (j) => j.timeout, cost)
    },
    findings
  };
}

// src/ui.ts
import { styleText } from "node:util";
var colour = process.env.FORCE_COLOR ? process.env.FORCE_COLOR !== "0" : !process.env.NO_COLOR && process.stdout.isTTY === true;
var paint = (style, text2) => colour ? styleText(style, text2, { validateStream: false }) : text2;
var bold = (s) => paint("bold", s);
var dim = (s) => paint("dim", s);
var red = (s) => paint(["bold", "red"], s);
var yellow = (s) => paint("yellow", s);
var green = (s) => paint("green", s);
var SELF = process.env.npm_command === "exec" ? "npx github:rajak73/pushfuse" : "pushfuse";
function table(rows) {
  const widths = (rows[0] ?? []).map((_, c) => Math.max(...rows.map((r) => (r[c] ?? "").length)));
  return rows.map((r) => `  ${r.map((cell, c) => c ? cell.padStart(widths[c]) : cell.padEnd(widths[c])).join("   ")}`).join("\n");
}
var clip2 = (s, max) => s.length > max ? `${s.slice(0, max - 1)}\u2026` : s;

// src/cli.ts
var HELP = `${bold("pushfuse")}: a fuse for your CI bill

  ${bold("init")}       Scan, then fix, guard and arm in one go. Asks before it changes anything.
  ${bold("scan")}       What one push can cost, and what makes it expensive. Works offline.
             Add owner/name to look at a repository on GitHub instead of this one.
  ${bold("fix")}        Add missing time limits and stop outdated runs. Shows the change first.
  ${bold("arm")}        Install a git hook that stops pushes once a limit is reached.
  ${bold("guard")}      Put the same limit in front of your jobs on GitHub. Shows the change first.
  ${bold("disarm")}     Remove the hook.
  ${bold("status")}     What this clone has pushed in the last 24 hours.
  ${bold("reset")}      Start the count again after the fuse has blown.
  ${bold("report")}     Where the minutes really went, from GitHub's run history.
  ${bold("reconcile")}  Compare that, day by day, with what GitHub invoiced. Needs an owner's token.
  ${bold("stop")}       Cancel every run that is queued or running now.

Options
  --here              scan: use the current branch and committed changes since origin
  --branch <name>     scan: pretend to push this branch (default: a feature branch with an open PR)
  --pushes <n>        scan: pushes a day for the agent estimate (default 50)
  --gap <minutes>     scan: time between two pushes (default 5)
  --max-usd <n>       scan: exit with 1 when the worst case for one push is higher
  --timeout <n>       fix, init: time limit for jobs we have no history for (default 30)
  --write             fix, guard: change the files. init: do it without asking
  --repo <owner/name> report, reconcile, stop: another repository (default: origin)
  --days <n>          report: how far back to look (default 7)
                      reconcile: whole days before today (default 7, at most ${MAX_RECONCILE_DAYS})
  --public            scan: price standard runners at $0, as GitHub does for public repositories
  --yes               stop: really cancel. init: do it without asking
  --json              scan, report, reconcile: print JSON
  --csv               report: print one line per billed job, for a spreadsheet

Exit codes
  0  done
  1  over a limit (a stopped push, or scan --max-usd), fix or guard found changes to make,
     or something is left for you to do (the message says what)
  2  the command could not run, for example outside a git repository
`;
var UserError = class extends Error {
};
var { values: opt, positionals } = parse3();
function parse3() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        here: { type: "boolean" },
        branch: { type: "string" },
        pushes: { type: "string" },
        gap: { type: "string" },
        "max-usd": { type: "string" },
        timeout: { type: "string" },
        write: { type: "boolean" },
        repo: { type: "string" },
        days: { type: "string" },
        public: { type: "boolean" },
        yes: { type: "boolean" },
        json: { type: "boolean" },
        csv: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" }
      }
    });
  } catch (e) {
    console.error(`pushfuse: ${e.message}`);
    process.exit(2);
  }
}
function number(name2, fallback) {
  const raw = opt[name2];
  if (raw === void 0) return fallback;
  const n = Number(raw);
  if (raw.trim() === "" || !(n >= 0)) throw new UserError(`--${name2} should be a number, 0 or more`);
  return n;
}
var cwd = process.cwd();
var inGit = () => tryGit(cwd, "rev-parse", "--git-dir") !== void 0;
var needGit = () => {
  if (!inGit()) throw new UserError("run this inside a git repository");
};
var ledger = () => new Ledger(stateDir(cwd));
var count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
var print = (s = "") => console.log(s);
function currentPush() {
  needGit();
  const branch = tryGit(cwd, "branch", "--show-current");
  if (!branch) throw new UserError("scan --here needs a branch. Switch to a branch to leave detached HEAD.");
  const to = tryGit(cwd, "rev-parse", "--verify", "HEAD");
  if (!to) throw new UserError("scan --here needs a commit on the current branch");
  return pushScenario(cwd, "origin", defaultBranch(cwd), { branch, from: `refs/remotes/origin/${branch}`, to });
}
async function runScan(name2, next = true) {
  if (opt.here && (name2 !== void 0 || opt.repo !== void 0 || opt.branch !== void 0)) {
    throw new UserError("scan --here uses the current branch. Omit the repository name, --repo and --branch.");
  }
  const here = opt.here ? currentPush() : void 0;
  let remote;
  if (name2 !== void 0) {
    const slug = readSlug(name2);
    if (!slug) throw new UserError(`"${name2}" is not a repository. Write it as owner/name`);
    remote = await fetchRepo(slug, { token: findToken(process.env), api: process.env.GITHUB_API_URL });
  }
  const root = repoRoot(cwd);
  const repo = remote?.repo ?? loadRepo(root);
  if (!here && repo.workflows.length === 0 && repo.errors.length === 0) {
    print(`No workflows ${remote ? `run in ${remote.slug}` : "found in .github/workflows"}, so pushes ${remote ? "there" : "here"} cost nothing.`);
    return;
  }
  const config = remote ? DEFAULTS : loadConfig(root);
  const publicRepo = opt.public ?? remote?.publicRepo ?? config.publicRepo;
  const asPrivate = remote?.publicRepo && !opt.public;
  const base = here?.defaultBranch ?? remote?.defaultBranch ?? defaultBranch(cwd);
  const branch = here?.branch ?? opt.branch ?? "feature/example";
  const repository = remote?.slug ?? originSlug(cwd);
  const durations = !remote && inGit() ? ledger().durations() : {};
  const result = scan(repo, {
    scenario: here ?? { branch, defaultBranch: base, pullRequest: branch !== base },
    pushes: number("pushes", 50),
    gap: number("gap", 5),
    publicRepo,
    asPrivate,
    assumeMinutes: config.assumeMinutes,
    durations,
    repository
  });
  let excludedWorkflows = 0;
  if (here) {
    const unfiltered = jobsForPush(repo, { branch, defaultBranch: base, pullRequest: here.pullRequest }, { repository, publicRepo });
    const excluded = new Set(unfiltered.map((job) => job.startedBy));
    for (const job of result.jobs) excluded.delete(job.startedBy);
    excludedWorkflows = excluded.size;
  }
  const max = opt["max-usd"] === void 0 ? Infinity : number("max-usd", 0);
  if (result.perPush.worst > max) process.exitCode = 1;
  if (opt.json) {
    print(JSON.stringify({
      ...remote && { repository: remote.slug, disabled: remote.disabled },
      ...here && { scenario: { ...here, files: here.files ?? null, prFiles: here.prFiles ?? null }, excludedWorkflows },
      ...result,
      errors: repo.errors,
      cost: basis("estimated"),
      pricesCheckedOn: PRICE_LIST.version
    }, null, 2));
    return;
  }
  const { jobs, perPush, agentDay } = result;
  const target = branch === base ? `to ${base}` : `to ${here ? branch : "a branch"} with an open pull request`;
  const { text: text2, notes } = countJobs(jobs);
  print();
  print(bold(`${remote ? `${remote.slug}: one` : "One"} push ${target} starts ${text2}.`));
  if (here) {
    print(dim(`Path filters leave out ${count(excludedWorkflows, "workflow")} for this push.`));
    if (!here.files) notes.push("Push files unknown. Counting all push paths.");
    if (here.pullRequest && !here.prFiles) notes.push("Pull request files unknown. Counting all pull request paths.");
  }
  if (remote?.disabled.length) notes.push(`${count(remote.disabled.length, "workflow")} switched off on GitHub, so not counted.`);
  for (const note of notes) print(dim(note));
  print();
  if (publicRepo && !asPrivate && perPush.worst === 0) {
    print("They cost nothing, because standard runners are free in public repositories.");
    return;
  }
  print(table([
    ["If every job ends within a minute", usd(perPush.lowest)],
    [isMeasured({ durations }) ? "If every job takes its usual time" : `If every job takes ${config.assumeMinutes} minutes`, usd(perPush.expected)],
    ["If every job hangs until GitHub stops it", usd(perPush.worst)]
  ]));
  print();
  print(`An agent that pushes ${agentDay.pushes} times in a day: about ${bold(usd(agentDay.expected))}, and up to ${red(usd(agentDay.worst))} if jobs hang.`);
  const tag = (f) => f.level === "high" ? red("HIGH") : f.level === "medium" ? yellow("MED ") : dim("INFO");
  if (result.findings.length) print(`
${bold("What makes it expensive")}`);
  const shown = result.findings.slice(0, 12);
  for (const f of shown) print(`  ${tag(f)}  ${f.where}: ${f.problem}${f.usd ? dim(` (${usd(f.usd)})`) : ""}`);
  if (result.findings.length > shown.length) print(dim(`  and ${result.findings.length - shown.length} more, see --json`));
  for (const e of repo.errors) print(`  ${yellow("SKIP")}  ${e.path}: ${e.message}`);
  print();
  const where = remote ? "in a clone, " : "";
  if (next && result.findings.some((f) => f.fixable)) print(`Next: ${where}${bold(`${SELF} fix`)} shows a repair, and ${bold(`${SELF} arm`)} stops runaway pushes.`);
  else if (next) print(`Next: ${where}${bold(`${SELF} arm`)} stops runaway pushes.`);
  if (asPrivate) print(dim("This repository is public, so standard runners are free. The dollars show what a private one would pay."));
  print(dim(sourceNote("estimated")));
  if (remote) return;
  if (!isMeasured({ durations })) print(dim(`The ${config.assumeMinutes} minutes are a guess. Run "${SELF} report" once to use your real run times.`));
  if (!publicRepo) print(dim("The prices are for a private repository. For a public one, add --public."));
}
function planFixes(repo) {
  const timeout = number("timeout", 30);
  if (timeout < 1) throw new UserError("--timeout should be at least 1");
  return fixRepo(repo, inGit() ? ledger().durations() : {}, timeout);
}
function runFix() {
  showEdits(planFixes(loadRepo(repoRoot(cwd))), "fix", "Nothing to fix.", "Check that no job needs longer than its new limit, then commit.");
}
function runGuard() {
  showEdits(
    guardRepo(loadRepo(repoRoot(cwd))),
    "guard",
    "Nothing to guard.",
    `Commit it, then make "fuse" a required check, because GitHub lets skipped jobs through.`
  );
}
function printEdits(fixes) {
  for (const f of fixes) {
    if (!f.edits.length && !f.notes.length) continue;
    print(bold(f.path));
    for (const e of f.edits) {
      print(dim(`  line ${e.line}: ${e.why}`));
      for (const l of e.removed ?? []) print(red(`  - ${l}`));
      for (const l of e.added.filter(Boolean)) print(green(`  + ${l}`));
    }
    for (const n of f.notes) print(yellow(`  not changed: ${n}`));
    print();
  }
  return fixes.filter((f) => f.edits.length);
}
var save = (files) => {
  for (const f of files) writeFileSync3(join5(repoRoot(cwd), f.path), f.text);
};
function showEdits(fixes, command, nothing, next) {
  const changed = printEdits(fixes);
  if (changed.length === 0) {
    print(nothing);
    return;
  }
  const files = count(changed.length, "file");
  if (opt.write) {
    save(changed);
    print(green(`Changed ${files}.`) + ` ${next}`);
    return;
  }
  print(`Run ${bold(`${SELF} ${command} --write`)} to change ${files}.`);
  process.exitCode = 1;
}
async function agree(question) {
  if (opt.yes || opt.write) return true;
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } catch {
    print();
    return false;
  } finally {
    rl.close();
  }
}
async function runInit() {
  needGit();
  await runScan(void 0, false);
  const repo = loadRepo(repoRoot(cwd));
  if (repo.workflows.length === 0) return;
  const fixed = planFixes(repo);
  const guarded = guardRepo({ ...repo, workflows: fixed.map((f) => parseWorkflow(f.path, f.text)) });
  print();
  for (const [title, edits] of [["Time limits and cancel rules", fixed], ["A fuse in front of your jobs", guarded]]) {
    print(bold(title));
    if (!printEdits(edits).length) print("  Nothing to add.\n");
  }
  const changed = guarded.filter((f, i) => f.text !== repo.workflows[i].text);
  const files = count(changed.length, "file");
  if (!await agree(changed.length ? `Change ${files} and install the push hook?` : "Install the push hook?")) {
    print(`Nothing was changed. Run ${bold(`${SELF} init --yes`)} to make these changes.`);
    return;
  }
  save(changed);
  if (changed.length) print(green(`Changed ${files}.`));
  runArm();
  if (!changed.length) return;
  const origin = tryGit(cwd, "remote", "get-url", "origin") ?? "";
  const rules = origin.includes("github.com") ? ` at https://github.com/${parseSlug(origin)}/settings/rules` : "";
  print("\nNext: commit and push the workflow changes.");
  if (guarded.some((f) => f.edits.length)) print(`Then make "fuse" a required check${rules}, because GitHub lets skipped jobs through.`);
}
function runArm() {
  needGit();
  const root = repoRoot(cwd);
  const { limits } = loadConfig(root);
  const bundle = fileURLToPath(import.meta.url);
  if (!bundle.endsWith("js")) throw new UserError('build first with "npm run build", then run dist/pushfuse.js');
  const result = arm(cwd, bundle);
  if (!result.ok) {
    print(
      yellow(
        result.shared ? "Your git hooks are in a folder that other repositories may share, so pushfuse did not change it." : "This repository already has a pre-push hook, and pushfuse did not change it."
      )
    );
    print(`Add this line to ${result.path}, before anything that reads standard input:

  ${result.line}
`);
    process.exitCode = 1;
    return;
  }
  print(green("Armed.") + ` Pushes from this clone and its worktrees stop at:`);
  print(table([
    ["Pushes to one branch in an hour", String(limits.pushesPerHour)],
    ["One branch in 24 hours", usd(limits.usdPerBranchPerDay)],
    ["The whole repository in 24 hours", usd(limits.usdPerDay)]
  ]));
  print(dim(`Change the limits in ${CONFIG_FILE}. Run "${SELF} disarm" to remove the hook.`));
}
async function runPrePush() {
  try {
    const verdict = await checkPush({ cwd, remote: positionals[1] || "origin", stdin: readFileSync5(0, "utf8"), env: process.env });
    if (verdict.message) console.error(verdict.message);
    if (!verdict.allowed) process.exitCode = 1;
  } catch (e) {
    console.error(`pushfuse: could not check this push, so it was let through (${e.message})`);
  }
}
function runStatus() {
  needGit();
  const { limits } = loadConfig(repoRoot(cwd));
  const now = Date.now();
  const recent = ledger().recent(now);
  if (recent.length === 0) {
    print("No pushes counted in the last 24 hours.");
    return;
  }
  const who = new Map(recent.map((e) => [e, whoPushed(e)]));
  const rows = [...Map.groupBy(recent, (e) => e.branch)].map(([branch, list2]) => [
    clip2(branch, 40),
    `${list2.filter((e) => withinHour(e, now)).length} in the last hour`,
    `${list2.length} in 24 hours`,
    usd(list2.reduce((s, e) => s + e.usd, 0)),
    [...new Set(list2.map((e) => who.get(e).label))].join("; ")
  ]);
  print(table(rows));
  print("\nWho pushed, and what shows it:");
  const groups = [...Map.groupBy(recent, (e) => who.get(e).text)];
  const width = Math.max(...groups.map(([, list2]) => String(list2.length).length));
  for (const [text2, list2] of groups) print(`  ${String(list2.length).padStart(width)} ${list2.length === 1 ? "push  " : "pushes"}  ${text2}`);
  print(`
Total: ${bold(usd(recent.reduce((s, e) => s + e.usd, 0)))} of ${usd(limits.usdPerDay)}, estimated.`);
  const older = recent.filter((e) => e.prices !== PRICE_LIST.version).length;
  if (older) print(dim(`${older} of these pushes ${older === 1 ? "was" : "were"} estimated with an earlier price list.`));
}
function whoPushed(e) {
  const a = attributionOf(e);
  if (a) return { label: label(a), text: describe(a) };
  const older = olderAgent(e);
  const name2 = older ?? "no agent";
  const found = older === void 0 ? "none" : older === UNKNOWN ? "an agent with no name" : "it";
  return { label: `${name2}, no evidence`, text: `${name2}, no evidence: counted by pushfuse 1.3 or earlier, which found ${found} in the shell's variables and kept no evidence.` };
}
async function runReset() {
  needGit();
  const shell = shellAgent(process.env);
  if (shell) {
    throw new UserError(`"reset" is for the person in charge, and this shell belongs to an agent (${label(shell)}: ${phrases(shell.evidence)}). Ask them to run it.`);
  }
  const l = ledger();
  await l.locked(() => l.append({ type: "reset", at: Date.now() }));
  print(green("Fuse reset.") + " The count starts again from zero.");
}
function client() {
  const slug = opt.repo ?? originSlug(cwd);
  if (!slug || !/^[\w.-]+\/[\w.-]+$/.test(slug)) throw new UserError("name the repository with --repo owner/name");
  return { slug, gh: new GitHub(slug, findToken(process.env)) };
}
async function runReport() {
  if (opt.json && opt.csv) throw new UserError("choose --json or --csv, not both");
  const { gh, slug } = client();
  const days = number("days", 7);
  const now = Date.now();
  const publicRepo = opt.public ?? await gh.isPublic();
  const history2 = await fetchHistory(gh, new Date(now - days * 864e5));
  const r = buildReport(history2, false, now);
  if (inGit() && slug === originSlug(cwd)) ledger().saveDurations(learnDurations(history2));
  if (opt.csv) {
    process.stdout.write(reportCsv(jobCosts(history2, false, now), slug));
    return;
  }
  if (opt.json) {
    print(JSON.stringify({ repository: slug, days, publicRepo, cost: basis("measured"), ...r }, null, 2));
    return;
  }
  if (r.runs === 0) {
    print(`No runs in ${slug} in the last ${count(days, "day")}.`);
    return;
  }
  print(`
${bold(slug)}, last ${count(days, "day")}: ${count(r.runs, "run")}, ${count(r.total.minutes, "minute")}, ${bold(usd(r.total.usd))} measured`);
  if (publicRepo) print(dim("This repository is public, so standard runners are free. The dollars show what a private one would pay."));
  if (r.outdated.minutes) print(`${red(usd(r.outdated.usd))} of that ran after a newer push had already replaced it. ${bold(`${SELF} fix`)} stops that.`);
  const section = (title, lines) => {
    print(`
${bold(title)}`);
    print(table(lines.slice(0, 5).map((l) => [clip2(l.name, 44), count(l.runs, "run"), `${l.minutes} min`, usd(l.usd)])));
  };
  section("By branch", r.branches);
  section("By workflow", r.workflows);
  section("By who started it", r.actors);
  print(`
${bold("By agent")}`);
  print(table(r.agents.slice(0, 5).map((l) => [l.name, count(l.runs, "run"), `${l.minutes} min`, usd(l.usd), l.evidence.length ? `from ${l.evidence.join(", ")}` : "nothing points to an agent"])));
  print(dim(`"${SELF} report --csv" says what shows the agent of each run.`));
  if (history2.length >= 1e3) print(yellow("\nGitHub lists at most 1,000 runs, so older ones are missing. Try fewer --days."));
  print(dim(`
${sourceNote("measured")}`));
  print(dim(`GitHub's invoice has the final word: "${SELF} reconcile" compares the two.`));
}
async function invoicedUsage(gh, account, period) {
  const rows = [];
  let unreadable = 0;
  for (const { year, month } of monthsOf(period)) {
    let body;
    try {
      body = await gh.billingUsage(account, year, month);
    } catch (e) {
      if (!(e instanceof GitHubError) || e.kind !== "forbidden" && e.kind !== "not-found") throw e;
      const who = account.organization ? `an owner or billing manager of ${account.login}` : account.login;
      const scope = e.scopes?.split(",")[0]?.trim();
      const how = scope ? ` GitHub accepts a token with the "${scope}" scope. With the gh CLI: gh auth refresh -h github.com -s ${scope}` : "";
      throw new UserError(
        `GitHub would not show the billing usage of ${account.login} (it answered ${e.status}). It shows it only to ${who}, with a classic token: fine-grained tokens don't work here.${how}`
      );
    }
    const part = readUsage(body);
    rows.push(...part.rows);
    unreadable += part.unreadable;
  }
  return { rows, unreadable };
}
async function runReconcile() {
  const { gh, slug } = client();
  const days = number("days", 7);
  if (!Number.isInteger(days) || days < 1 || days > MAX_RECONCILE_DAYS) {
    throw new UserError(`--days should be a whole number from 1 to ${MAX_RECONCILE_DAYS} for reconcile`);
  }
  const period = lastFullDays(days, Date.now());
  const { publicRepo, owner } = await gh.repository();
  const usage = await invoicedUsage(gh, owner, period);
  const runsFrom = new Date(period.since - LONGEST_JOB_MS);
  const history2 = await fetchHistory(gh, runsFrom);
  const r = reconcile(history2, usage, { repository: slug, account: owner, period, publicRepo });
  const from = period.days[0];
  const to = period.days.at(-1);
  const cut = history2.length >= 1e3;
  if (opt.json) {
    const sources = { measured: basis("measured"), invoiced: basis("invoiced") };
    print(JSON.stringify({ ...r, from, to, publicRepo, runsFrom: runsFrom.toISOString(), historyCut: cut, sources }, null, 2));
    return;
  }
  print(`
${bold(slug)}, ${from} to ${to}, in UTC days`);
  const footer = () => {
    print(`All Actions minutes of ${owner.login} in these days: ${usd(r.accountMinutes.gross)} at list price, ${usd(r.accountMinutes.net)} charged.`);
    if (r.unreadable) print(yellow(`GitHub's report had ${count(r.unreadable, "row")} that pushfuse could not read, left out of the totals. Please open an issue.`));
  };
  if (!r.byRepository) {
    print(yellow(`GitHub's billing report for ${owner.login} names no repository, so none of it can be matched to ${slug}.`));
    footer();
    return;
  }
  const spent = (minutes, dollars) => `${minutes} min  ${usd(dollars)}`;
  print(table([
    ["", "Measured", "Invoiced", "Charged"],
    ...r.days.map((d) => [d.day, spent(d.measured.minutes, d.measured.usd), spent(d.invoiced.minutes, d.invoiced.gross), usd(d.invoiced.net)]),
    ["Total", spent(r.total.measured.minutes, r.total.measured.usd), spent(r.total.invoiced.minutes, r.total.invoiced.gross), usd(r.total.invoiced.net)]
  ]));
  print();
  const { measured, invoiced } = r.total;
  const cents = (n) => Math.round(n * 100);
  const gap = invoiced.gross - measured.usd;
  if (cents(invoiced.gross) === cents(measured.usd)) print("The run history and the invoice agree.");
  else if (invoiced.minutes === measured.minutes) {
    print(`The minutes agree, so the ${usd(Math.abs(gap))} between them is in the price per minute, from the price list of ${PRICE_LIST.version}.`);
  } else if (gap > 0) {
    const before = `${runsFrom.toISOString().slice(0, 16).replace("T", " ")} UTC`;
    const missing = [`runs created before ${before}`, "runs deleted since", ...cut ? ["runs past the 1,000 that GitHub lists"] : []];
    const list2 = `${missing.slice(0, -1).join(", ")} or ${missing.at(-1)}`;
    print(`GitHub invoiced ${usd(gap)} more than the run history shows. The history has no ${list2}.`);
  } else print(`The run history shows ${usd(-gap)} more than GitHub invoiced.`);
  if (r.guessed.length) print(`Priced as a guess, because they are not on GitHub's price list: ${r.guessed.join("; ")}.`);
  if (r.other.gross > 0) print(`Storage and other Actions usage of ${slug}, which job times can't show: ${usd(r.other.gross)} at list price, ${usd(r.other.net)} charged.`);
  footer();
  print(dim(`
${sourceNote("measured")} A job counts on the UTC day it finished.`));
  print(dim(`${sourceNote("invoiced")} "Invoiced" is at list price, "Charged" after the usage your plan includes.`));
}
async function runStop() {
  const { gh, slug } = client();
  const runs = await gh.activeRuns();
  if (runs.length === 0) {
    print(`Nothing is running in ${slug}.`);
    return;
  }
  for (const r of runs) print(`  ${clip2(r.name, 30)}  ${dim(clip2(r.head_branch ?? "", 40))}  ${r.status}`);
  if (!opt.yes) {
    print(`
Run ${bold(`${SELF} stop --yes`)} to cancel ${runs.length === 1 ? "this run" : `these ${runs.length} runs`}.`);
    return;
  }
  const results = await Promise.allSettled(runs.map((r) => gh.cancel(r.id)));
  const failed = results.filter((x) => x.status === "rejected");
  print(green(`
Asked GitHub to cancel ${runs.length - failed.length} of ${runs.length}.`));
  if (failed.length) {
    print(yellow(String(failed[0].reason.message)));
    process.exitCode = 1;
  }
}
var commands = {
  init: runInit,
  scan: () => runScan(positionals[1]),
  fix: runFix,
  arm: runArm,
  guard: runGuard,
  disarm: () => {
    needGit();
    print(disarm(cwd) ? "Disarmed. The hook is gone." : "There was no pushfuse hook to remove.");
  },
  status: runStatus,
  reset: runReset,
  report: runReport,
  reconcile: runReconcile,
  stop: runStop,
  "pre-push": runPrePush
};
var name = positionals[0] ?? (opt.help || opt.version ? "" : "scan");
try {
  if (opt.version) print("1.3.0");
  else if (opt.help || name === "help") print(HELP);
  else if (opt.here && name !== "scan") throw new UserError("--here is only for scan");
  else if (!Object.hasOwn(commands, name)) throw new UserError(`there is no "${name}" command, see pushfuse --help`);
  else await commands[name]();
} catch (e) {
  console.error(`pushfuse: ${e.message}`);
  process.exitCode = 2;
}
