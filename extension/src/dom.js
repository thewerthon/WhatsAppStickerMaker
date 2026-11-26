// DOM helpers shared by the panel components. No innerHTML: WhatsApp Web enforces Trusted Types.
(() => {

  const StickerMaker = (globalThis.StickerMaker = globalThis.StickerMaker || {});

  const EVENT_PREFIX = "on";

  /** Creates an element with properties, attributes, listeners ("onFoo") and children. */
  function createElement(tag, properties, ...children) {

    const element = document.createElement(tag);

    for (const [key, value] of Object.entries(properties || {})) applyProperty(element, key, value);

    for (const child of children.flat()) {

      if (child == null) continue;

      element.append(child.nodeType ? child : document.createTextNode(String(child)));

    }

    return element;

  }

  function applyProperty(element, key, value) {

    if (key === "class") element.className = value;
    else if (key === "style") element.style.cssText = value;
    else if (key.startsWith(EVENT_PREFIX)) element.addEventListener(key.slice(EVENT_PREFIX.length), value);
    else if (key in element) element[key] = value;
    else element.setAttribute(key, value);

  }

  StickerMaker.dom = { createElement };

})();
