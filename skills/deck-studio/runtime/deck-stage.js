(() => {
  const DESIGN_WIDTH = 1920;
  const DESIGN_HEIGHT = 1080;
  const CONTROL_HIDE_MS = 1600;
  const CONTROL_TAP_MS = 4000; // No pointer moves on the way to a button that a finger is looking for.

  const clampIndex = (value, total) => Math.max(0, Math.min(total - 1, value));
  const pad2 = (value) => String(value).padStart(2, "0");

  const state = {
    index: 0,
    numberBuffer: null,
    controlsTimer: 0,
    numberTimer: 0,
  };

  const stage = document.querySelector(".deck-stage");
  const slides = Array.from(document.querySelectorAll(".slide"));

  if (!stage || slides.length === 0) {
    document.documentElement.dataset.webSlidesError = "missing-stage-or-slides";
    return;
  }

  const controls = document.createElement("nav");
  controls.className = "deck-controls";
  controls.setAttribute("aria-label", "Slide controls");
  controls.innerHTML = `
    <button class="deck-button" type="button" data-action="prev" aria-label="Previous slide">‹</button>
    <span class="deck-count" aria-live="polite"><span data-current>01</span>/<span data-total>${pad2(slides.length)}</span></span>
    <button class="deck-button" type="button" data-action="next" aria-label="Next slide">›</button>
    <button class="deck-button" type="button" data-action="reset" aria-label="Reset to first slide" title="Reset to first slide (R)" aria-keyshortcuts="R"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2.7 8.4M3 4v6h6"/></svg></button>
  `;

  document.body.append(controls);
  stage.tabIndex = -1;

  const currentEl = controls.querySelector("[data-current]");
  const prevButton = controls.querySelector('[data-action="prev"]');
  const nextButton = controls.querySelector('[data-action="next"]');

  const scaleStage = () => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const scale = Math.min(viewportWidth / DESIGN_WIDTH, viewportHeight / DESIGN_HEIGHT);
    const left = (viewportWidth - DESIGN_WIDTH * scale) / 2;
    const top = (viewportHeight - DESIGN_HEIGHT * scale) / 2;
    stage.style.transform = `translate(${left}px, ${top}px) scale(${scale})`;
    stage.dataset.scale = String(scale);
    stage.dataset.offsetLeft = String(left);
    stage.dataset.offsetTop = String(top);
  };

  const showControls = (ms = CONTROL_HIDE_MS) => {
    controls.dataset.visible = "true";
    window.clearTimeout(state.controlsTimer);
    state.controlsTimer = window.setTimeout(() => {
      controls.dataset.visible = "false";
    }, ms);
  };

  const dispatchSlideChange = (previousIndex, reason) => {
    const event = new CustomEvent("webslides:slidechange", {
      bubbles: true,
      detail: {
        index: state.index,
        previousIndex,
        total: slides.length,
        reason,
        slide: slides[state.index],
      },
    });
    stage.dispatchEvent(event);
  };

  const goTo = (targetIndex, reason = "api") => {
    if (!Number.isInteger(targetIndex)) return state.index;
    const nextIndex = clampIndex(targetIndex, slides.length);
    const previousIndex = state.index;
    // Native hash links can dispatch both popstate and hashchange. The second
    // notification must not cancel number entry begun after the first one.
    if (reason !== "history" || nextIndex !== previousIndex) {
      window.clearTimeout(state.numberTimer);
      state.numberBuffer = null;
    }
    const hash = `#slide-${nextIndex + 1}`;
    if (window.location.hash !== hash) {
      const method = reason === "init" || reason === "history" ? "replaceState" : "pushState";
      window.history[method](null, "", hash);
    }
    if (nextIndex === previousIndex && reason !== "init") {
      showControls();
      return state.index;
    }

    if (slides[previousIndex].contains(document.activeElement)) stage.focus({ preventScroll: true });
    slides.forEach((slide, slideIndex) => {
      const active = slideIndex === nextIndex;
      slide.classList.toggle("active", active);
      slide.classList.toggle("visible", active);
      slide.setAttribute("aria-hidden", active ? "false" : "true");
      slide.inert = !active;
      if (active) {
        slide.dataset.active = "true";
      } else {
        delete slide.dataset.active;
      }
    });

    state.index = nextIndex;
    currentEl.textContent = pad2(nextIndex + 1);
    // Not `disabled`: that would drop the focus of whoever just pressed the button.
    prevButton.setAttribute("aria-disabled", String(nextIndex === 0));
    nextButton.setAttribute("aria-disabled", String(nextIndex === slides.length - 1));
    document.documentElement.dataset.currentSlide = String(nextIndex + 1);
    showControls();
    dispatchSlideChange(previousIndex, reason);
    return state.index;
  };

  const next = (reason = "api") => goTo(state.index + 1, reason);
  const prev = (reason = "api") => goTo(state.index - 1, reason);
  const reset = (reason = "api") => goTo(0, reason);

  // The slide an address names, or the one that holds what it names, such as a footnote.
  const parseHashIndex = () => {
    const [, number] = /^#slide-([1-9]\d*)$/.exec(window.location.hash) ?? [];
    if (number) return clampIndex(Number(number) - 1, slides.length);
    let name = window.location.hash.slice(1);
    try { name = decodeURIComponent(name); } catch { /* A stray % stands for itself. */ }
    const named = document.getElementById(name);
    const index = slides.findIndex((slide) => slide.contains(named));
    return index < 0 ? state.index : index;
  };

  const flushNumberBuffer = () => {
    const target = state.numberBuffer;
    state.numberBuffer = null;
    if (target > 0) goTo(target - 1, "keyboard");
  };

  const handleKeydown = (event) => {
    // On a slide control only Space and Enter are the button's own keys, and Enter also ends a slide number.
    const taken = controls.contains(event.target) ? event.key === " " || (event.key === "Enter" && state.numberBuffer === null)
      : isInteractive(event.target) || scrolls(event.target, "Width") || scrolls(event.target, "Height");
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.isComposing || taken) return;

    if (/^\d$/.test(event.key)) {
      state.numberBuffer = Math.min((state.numberBuffer ?? 0) * 10 + Number(event.key), slides.length);
      window.clearTimeout(state.numberTimer);
      state.numberTimer = window.setTimeout(flushNumberBuffer, 700);
      showControls();
      event.preventDefault();
      return;
    }

    if (event.key === "Escape" || event.key === "Enter") {
      if (state.numberBuffer === null) return;
      window.clearTimeout(state.numberTimer);
      if (event.key === "Enter") flushNumberBuffer();
      else state.numberBuffer = null;
      event.preventDefault();
      return;
    }

    const actions = {
      ArrowRight: () => next("keyboard"),
      PageDown: () => next("keyboard"),
      " ": () => next("keyboard"),
      ArrowLeft: () => prev("keyboard"),
      PageUp: () => prev("keyboard"),
      Home: () => goTo(0, "keyboard"),
      End: () => goTo(slides.length - 1, "keyboard"),
      r: () => reset("keyboard"),
      R: () => reset("keyboard"), // with Caps Lock on
    };

    const action = actions[event.key];
    if (action) {
      action();
      event.preventDefault();
    }
  };

  // A slide, or something around the slides, can take the focus without being something to operate.
  const isInteractive = (target) => {
    const control = target instanceof Element && target.closest(
      'a, button, label, input, textarea, select, summary, video, audio, [contenteditable]:not([contenteditable="false"]), [tabindex], .deck-controls, [role="button"], [role="link"], [role="textbox"], [role="slider"], [role="menu"], [role="tablist"]',
    );
    return Boolean(control) && !control.matches('.slide') && !control.querySelector('.slide');
  };

  // Whether the target lies in a box that scrolls that way, such as a wide table.
  const scrolls = (target, way) => {
    for (let box = target; box instanceof Element && box !== stage; box = box.parentElement) {
      if (box[`scroll${way}`] > box[`client${way}`] &&
          /auto|scroll/.test(getComputedStyle(box)[way === "Width" ? "overflowX" : "overflowY"])) return true;
    }
    return false;
  };

  const handlePointerAction = (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    if (!target) return;
    const action = target.dataset.action;
    if (action === "next") next("tap");
    if (action === "prev") prev("tap");
    if (action === "reset") reset("tap");
  };

  slides.forEach((slide, index) => {
    slide.setAttribute("role", "group");
    slide.setAttribute("aria-roledescription", "slide");
    slide.setAttribute("aria-label", `${index + 1} of ${slides.length}`);
    if (!slide.dataset.title) {
      slide.dataset.title = `Slide ${index + 1}`;
    }
  });

  window.addEventListener("resize", scaleStage);
  window.addEventListener("orientationchange", scaleStage);
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("hashchange", () => goTo(parseHashIndex(), "history"));
  window.addEventListener("popstate", () => goTo(parseHashIndex(), "history"));
  controls.addEventListener("click", handlePointerAction);
  // A pressed button would keep the focus, and with it the keys that a keyboard
  // or a presenter's clicker sends, so a press hands the focus to the stage.
  // Tabbing to a button still focuses it, and activating it there keeps it.
  controls.addEventListener("pointerdown", () => stage.focus({ preventScroll: true }));
  controls.addEventListener("mousedown", (event) => event.preventDefault());
  controls.addEventListener("focusin", () => showControls());
  controls.addEventListener("focusout", () => showControls());
  // In a page that is zoomed in, a finger moves the slide and never turns it.
  const zoomedIn = () => {
    try { return window.top.visualViewport.scale > 1.01; } catch { return false; }
  };
  // Observe taps without adding an overlay above audience links or controls.
  let touchStart = null;
  document.addEventListener("pointerdown", (event) => {
    touchStart = event.pointerType === "touch" && !isInteractive(event.target)
      ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  });
  document.addEventListener("pointercancel", () => { touchStart = null; });
  document.addEventListener("pointerup", (event) => {
    const start = touchStart;
    touchStart = null;
    if (!start || start.id !== event.pointerId || event.defaultPrevented || isInteractive(event.target) ||
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) return;
    if (zoomedIn()) showControls(CONTROL_TAP_MS);
    else if (event.clientX < window.innerWidth / 3) prev("tap");
    else if (event.clientX > window.innerWidth * 2 / 3) next("tap");
    else showControls(CONTROL_TAP_MS);
  });
  // A sideways swipe turns the page too, unless it scrolls what it touches.
  // Touch events, because a browser may cancel the pointer once a finger moves.
  let swipeStart = null;
  document.addEventListener("touchstart", (event) => {
    const [touch] = event.touches;
    const free = event.touches.length === 1 && !isInteractive(event.target) && !scrolls(event.target, "Width");
    swipeStart = free ? { x: touch.clientX, y: touch.clientY } : null;
  }, { passive: true });
  // Chrome on a touchscreen would answer the same finger by going Back, out of the deck.
  document.addEventListener("touchmove", (event) => {
    const [touch] = event.touches;
    if (swipeStart && event.cancelable && !zoomedIn() &&
        Math.abs(touch.clientX - swipeStart.x) > Math.abs(touch.clientY - swipeStart.y)) event.preventDefault();
  }, { passive: false });
  document.addEventListener("touchcancel", () => { swipeStart = null; });
  document.addEventListener("touchend", (event) => {
    const start = swipeStart;
    swipeStart = null;
    if (!start || event.touches.length > 0 || zoomedIn()) return;
    const [touch] = event.changedTouches;
    const across = touch.clientX - start.x;
    if (Math.abs(across) < 50 || Math.abs(across) < 2 * Math.abs(touch.clientY - start.y)) return;
    if (across < 0) next("swipe");
    else prev("swipe");
  }, { passive: true });
  document.addEventListener("pointermove", () => showControls());

  window.WebSlidesStudio = {
    current: () => state.index,
    total: () => slides.length,
    goTo,
    next,
    prev,
    reset,
    scaleStage,
  };

  scaleStage();
  goTo(parseHashIndex(), "init");
  document.documentElement.dataset.webSlidesReady = "true";
})();
