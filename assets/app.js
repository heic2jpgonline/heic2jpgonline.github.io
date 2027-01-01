"use strict";
/* heic2jpgonline tool logic. All processing is local to the browser. */
function formatBytes(bytes) {
  if (!isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}
function jpgName(name) {
  var base = String(name || "photo").replace(/\.[^.]*$/, "");
  if (!base) base = "photo";
  return base + ".jpg";
}
function isHeicFile(file) {
  if (!file) return false;
  var n = (file.name || "").toLowerCase();
  var t = (file.type || "").toLowerCase();
  return /\.(heic|heif|hif)$/.test(n) || t === "image/heic" || t === "image/heif" || t === "image/heic-sequence" || t === "image/heif-sequence";
}
function isImageFile(file) {
  if (!file) return false;
  if (isHeicFile(file)) return true;
  var n = (file.name || "").toLowerCase();
  var t = (file.type || "").toLowerCase();
  return t.indexOf("image/") === 0 || /\.(jpe?g|png|webp|gif|bmp|avif|tiff?)$/.test(n);
}
function clampQuality(q) {
  q = Number(q);
  if (!isFinite(q)) return 0.92;
  if (q > 1) q = q / 100;
  return Math.min(1, Math.max(0.1, q));
}
var CRC_TABLE = null;
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[n] = c >>> 0;
    }
  }
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function dosDateTime(date) {
  var d = date || new Date();
  var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
  var day = (((Math.max(1980, d.getFullYear()) - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time: time, date: day };
}
function makeZipBlob(files) {
  /* files: [{name, bytes:Uint8Array}] stored without compression. */
  var enc = new TextEncoder();
  var chunks = [];
  var central = [];
  var offset = 0;
  var stamp = dosDateTime(new Date());
  files.forEach(function (f) {
    var nameBytes = enc.encode(f.name);
    var crc = crc32(f.bytes);
    var local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, stamp.time, true);
    local.setUint16(12, stamp.date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.bytes.length, true);
    local.setUint32(22, f.bytes.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, f.bytes);
    var cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, stamp.time, true);
    cen.setUint16(14, stamp.date, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.bytes.length, true);
    cen.setUint32(24, f.bytes.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + f.bytes.length;
  });
  var centralSize = central.reduce(function (s, c) { return s + c.length; }, 0);
  var end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  var all = chunks.concat(central, [new Uint8Array(end.buffer)]);
  if (typeof Blob !== "undefined") return new Blob(all, { type: "application/zip" });
  var total = all.reduce(function (s, c) { return s + c.length; }, 0);
  var out = new Uint8Array(total);
  var pos = 0;
  all.forEach(function (c) { out.set(c, pos); pos += c.length; });
  return out;
}
function scaledSize(w, h, maxDim) {
  maxDim = Number(maxDim) || 0;
  if (!maxDim || Math.max(w, h) <= maxDim) return { w: w, h: h };
  var r = maxDim / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * r)), h: Math.max(1, Math.round(h * r)) };
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = { formatBytes: formatBytes, jpgName: jpgName, isHeicFile: isHeicFile, isImageFile: isImageFile, clampQuality: clampQuality, crc32: crc32, makeZipBlob: makeZipBlob, scaledSize: scaledSize, dosDateTime: dosDateTime };
}
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", function () {
    var T = window.TOOL_TEXT || {};
    function t(k, fallback) { return T[k] || fallback; }
    var themeBtn = document.getElementById("theme-toggle");
    function syncThemeLabel() {
      var night = document.documentElement.getAttribute("data-theme") === "night";
      if (themeBtn) themeBtn.textContent = night ? t("day", "Day") : t("night", "Night");
    }
    if (themeBtn) themeBtn.addEventListener("click", function () {
      var night = document.documentElement.getAttribute("data-theme") === "night";
      document.documentElement.setAttribute("data-theme", night ? "day" : "night");
      try { localStorage.setItem("theme", night ? "day" : "night"); } catch (e) {}
      syncThemeLabel();
    });
    syncThemeLabel();
    var navToggle = document.getElementById("nav-toggle");
    var nav = document.getElementById("main-nav");
    if (navToggle && nav) navToggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    var lang = document.getElementById("lang-select");
    if (lang) lang.addEventListener("change", function () {
      window.location.href = lang.value === "en" ? "/" : "/" + lang.value + "/";
    });
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    }
    /* Guided tour (standards section 7): auto-advance in place, no modal. */
    var tourBtn = document.getElementById("howto-btn");
    var tourTip = document.getElementById("tour-tip");
    if (tourBtn && tourTip) {
      var tourSteps = [];
      try { tourSteps = JSON.parse(tourBtn.getAttribute("data-steps") || "[]"); } catch (e) { tourSteps = []; }
      var tourTargets = ["#dropzone", ".result-panel", ".easy-details", "#convert-btn", "#zip-btn", "#reset-btn"];
      var tourLabel = tourBtn.textContent;
      var tourRunning = false;
      var tourIndex = 0;
      var tourTimer = null;
      var tourTipTimer = null;
      var tourHighlighted = null;
      var tourOpenedDetails = null;
      var tourClearHighlight = function () {
        if (tourHighlighted) tourHighlighted.classList.remove("tour-highlight");
        tourHighlighted = null;
      };
      var tourRestoreDetails = function () {
        if (tourOpenedDetails) tourOpenedDetails.open = false;
        tourOpenedDetails = null;
      };
      var tourShowTip = function (msg, hideAfter) {
        clearTimeout(tourTipTimer);
        tourTip.textContent = msg;
        tourTip.hidden = false;
        if (hideAfter) tourTipTimer = setTimeout(function () { tourTip.hidden = true; }, hideAfter);
      };
      var tourEnd = function (msg, scrollBack) {
        tourRunning = false;
        clearTimeout(tourTimer);
        tourClearHighlight();
        tourRestoreDetails();
        tourBtn.textContent = tourLabel;
        tourBtn.classList.remove("touring");
        tourBtn.setAttribute("aria-pressed", "false");
        tourShowTip(msg, 2600);
        if (scrollBack && tourBtn.scrollIntoView) {
          tourBtn.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      };
      var tourStep = function () {
        if (!tourRunning) return;
        if (tourIndex >= tourSteps.length) {
          tourEnd(tourBtn.getAttribute("data-ready") || "Ready to use the tool!", true);
          return;
        }
        var selector = tourTargets[Math.min(tourIndex, tourTargets.length - 1)];
        var target = null;
        try { target = document.querySelector(selector); } catch (e) { target = null; }
        if (target && target.tagName === "DETAILS" && !target.open) {
          target.open = true;
          tourOpenedDetails = target;
        }
        var rect = target ? target.getBoundingClientRect() : null;
        if (!target || !rect || (rect.width === 0 && rect.height === 0)) {
          tourIndex += 1;
          tourStep();
          return;
        }
        tourClearHighlight();
        tourHighlighted = target;
        target.classList.add("tour-highlight");
        tourShowTip((tourIndex + 1) + ". " + tourSteps[tourIndex], 0);
        if (target.scrollIntoView) target.scrollIntoView({ behavior: "smooth", block: "center" });
        tourIndex += 1;
        tourTimer = setTimeout(tourStep, 3000);
      };
      var tourStart = function () {
        if (!tourSteps.length) {
          tourShowTip(tourBtn.getAttribute("data-ready") || "Ready to use the tool!", 2600);
          return;
        }
        tourRunning = true;
        tourIndex = 0;
        tourBtn.textContent = tourBtn.getAttribute("data-stop") || "\u25a0 Stop Tour";
        tourBtn.classList.add("touring");
        tourBtn.setAttribute("aria-pressed", "true");
        tourStep();
      };
      var tourStop = function () {
        if (!tourRunning) return;
        tourEnd(tourBtn.getAttribute("data-stopped") || "Tour stopped", false);
      };
      tourBtn.addEventListener("click", function () {
        if (tourRunning) tourStop(); else tourStart();
      });
      document.addEventListener("keydown", function (e) {
        if (tourRunning && e.key === "Escape") tourStop();
      });
    }
    var drop = document.getElementById("dropzone");
    if (!drop) return;
    var input = document.getElementById("file-input");
    var replaceInput = document.getElementById("replace-input");
    var list = document.getElementById("file-list");
    var status = document.getElementById("status");
    var convertBtn = document.getElementById("convert-btn");
    var resetBtn = document.getElementById("reset-btn");
    var zipBtn = document.getElementById("zip-btn");
    var resultText = document.getElementById("result-text");
    var quality = document.getElementById("quality");
    var qualityVal = document.getElementById("quality-value");
    var maxDim = document.getElementById("max-dim");
    var toast = document.getElementById("toast");
    var items = [];
    var replaceIndex = -1;
    var decoderPromise = null;
    function showToast(msg) {
      toast.textContent = msg;
      toast.classList.add("show");
      setTimeout(function () { toast.classList.remove("show"); }, 3200);
    }
    function setStatus(msg) { status.textContent = msg || ""; }
    function loadDecoder() {
      if (typeof window.heic2any === "function") return Promise.resolve();
      if (!decoderPromise) {
        decoderPromise = new Promise(function (resolve, reject) {
          var s = document.createElement("script");
          s.src = "/assets/heic2any.min.js";
          s.onload = resolve;
          s.onerror = function () { reject(new Error("decoder load failed")); };
          document.head.appendChild(s);
        });
      }
      return decoderPromise;
    }
    function nativeDecode(file) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () { resolve({ img: img, url: url }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("native decode failed")); };
        img.src = url;
      });
    }
    function canvasBlob(canvas, q) {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error("encode failed")); }, "image/jpeg", q);
      });
    }
    function decodeFile(file) {
      return nativeDecode(file).then(function (r) {
        return { bitmap: r.img, w: r.img.naturalWidth, h: r.img.naturalHeight, previewUrl: r.url };
      }).catch(function (err) {
        /* Common images (JPG, PNG, WebP) decode natively; only HEIC needs the bundled decoder. */
        if (!isHeicFile(file)) throw err;
        return loadDecoder().then(function () {
          return window.heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 });
        }).then(function (out) {
          var blob = Array.isArray(out) ? out[0] : out;
          var url = URL.createObjectURL(blob);
          return new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () { resolve({ bitmap: img, w: img.naturalWidth, h: img.naturalHeight, previewUrl: url }); };
            img.onerror = reject;
            img.src = url;
          });
        });
      });
    }
    function render() {
      list.innerHTML = "";
      items.forEach(function (item, idx) {
        var li = document.createElement("li");
        li.className = "file-item";
        var thumb = document.createElement("div");
        thumb.className = "file-thumb";
        if (item.previewUrl) {
          var img = document.createElement("img");
          img.alt = item.file.name;
          img.src = item.previewUrl;
          thumb.appendChild(img);
        } else if (item.error) {
          var errMark = document.createElement("span");
          errMark.className = "thumb-error";
          errMark.textContent = "!";
          thumb.appendChild(errMark);
        } else {
          var spinner = document.createElement("span");
          spinner.className = "spinner";
          spinner.setAttribute("aria-hidden", "true");
          var loadText = document.createElement("span");
          loadText.className = "thumb-loading";
          loadText.textContent = t("loadingShort", "Loading...");
          thumb.appendChild(spinner);
          thumb.appendChild(loadText);
        }
        var meta = document.createElement("div");
        meta.className = "file-meta";
        var strong = document.createElement("strong");
        strong.textContent = item.file.name;
        if (item.bitmap) {
          var badge = document.createElement("span");
          badge.className = "loaded-badge";
          badge.textContent = "\u2713 " + t("loaded", "Loaded");
          strong.appendChild(badge);
        }
        var span = document.createElement("span");
        var dims = item.w ? item.w + " x " + item.h + " px, " : "";
        var out = item.output ? " \u2192 " + jpgName(item.file.name) + " (" + formatBytes(item.output.size) + ")" : "";
        var state = item.error ? " " + item.error
          : item.output ? " " + t("readyShort", "Ready to download.")
          : item.bitmap ? " " + t("converting", "Converting in your browser...")
          : " " + t("loading", "Loading photos in your browser...");
        span.textContent = dims + formatBytes(item.file.size) + out + state;
        meta.appendChild(strong);
        meta.appendChild(span);
        var btns = document.createElement("div");
        btns.className = "file-btns";
        if (item.output) {
          var dl = document.createElement("a");
          dl.className = "btn small";
          dl.textContent = t("download", "Download");
          dl.href = item.outputUrl;
          dl.download = jpgName(item.file.name);
          btns.appendChild(dl);
        }
        var rep = document.createElement("button");
        rep.type = "button";
        rep.className = "btn small secondary";
        rep.textContent = t("replace", "Replace");
        rep.addEventListener("click", function () { replaceIndex = idx; replaceInput.click(); });
        var rem = document.createElement("button");
        rem.type = "button";
        rem.className = "btn small secondary";
        rem.textContent = t("remove", "Remove");
        rem.addEventListener("click", function () {
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
          if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
          items.splice(idx, 1);
          render();
        });
        btns.appendChild(rep);
        btns.appendChild(rem);
        li.appendChild(thumb);
        li.appendChild(meta);
        li.appendChild(btns);
        list.appendChild(li);
      });
      var ready = items.filter(function (i) { return i.bitmap; }).length;
      var done = items.filter(function (i) { return i.output; }).length;
      var pending = items.filter(function (i) { return !i.bitmap && !i.error; }).length;
      convertBtn.disabled = ready === 0 || converting;
      zipBtn.disabled = done === 0;
      if (done > 0 && pending === 0) {
        resultText.textContent = done + " " + t("ready", "JPG file(s) ready. Download one by one, or save all as a ZIP.");
      } else if (items.length > 0) {
        resultText.textContent = t("loading", "Loading photos in your browser...");
      } else {
        resultText.textContent = t("resultEmpty", "Your JPG files will appear here after conversion.");
      }
    }
    var converting = false;
    function convertItem(item) {
      if (!item.bitmap) return Promise.resolve();
      var q = clampQuality(quality ? quality.value : 92);
      var max = maxDim ? Number(maxDim.value) : 0;
      var size = scaledSize(item.w, item.h, max);
      var canvas = document.createElement("canvas");
      canvas.width = size.w;
      canvas.height = size.h;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size.w, size.h);
      ctx.drawImage(item.bitmap, 0, 0, size.w, size.h);
      return canvasBlob(canvas, q).then(function (blob) {
        if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
        item.output = blob;
        item.outputUrl = URL.createObjectURL(blob);
        render();
      });
    }
    function convertAll() {
      var targets = items.filter(function (i) { return i.bitmap; });
      if (!targets.length || converting) return Promise.resolve();
      converting = true;
      render();
      setStatus(t("converting", "Converting in your browser..."));
      var chain = Promise.resolve();
      targets.forEach(function (item) {
        chain = chain.then(function () { return convertItem(item); });
      });
      return chain.then(function () {
        converting = false;
        setStatus(t("done", "Done. Your JPG files are ready to download."));
        showToast("\u2713 " + t("doneShort", "Conversion complete"));
        render();
      }).catch(function () {
        converting = false;
        setStatus(t("decodeError", "Could not read this file."));
        render();
      });
    }
    function addFiles(fileList, replaceAt) {
      var files = Array.prototype.slice.call(fileList || []);
      var heic = files.filter(isImageFile);
      if (!heic.length) {
        setStatus(t("onlyHeic", "Please choose image files (HEIC, JPG, PNG or WebP)."));
        return Promise.resolve();
      }
      setStatus(t("loading", "Loading photos in your browser..."));
      /* Show every selected photo in the list instantly, before decoding. */
      var newItems = heic.map(function (file) {
        return { file: file, bitmap: null, w: 0, h: 0, previewUrl: "", output: null, outputUrl: "", error: "" };
      });
      if (typeof replaceAt === "number" && replaceAt >= 0 && items[replaceAt] && newItems.length === 1) {
        var old = items[replaceAt];
        if (old.previewUrl) URL.revokeObjectURL(old.previewUrl);
        if (old.outputUrl) URL.revokeObjectURL(old.outputUrl);
        items[replaceAt] = newItems[0];
      } else {
        items = items.concat(newItems);
      }
      render();
      if (window.innerWidth < 760 && list.scrollIntoView) {
        list.scrollIntoView({ block: "nearest" });
      }
      var chain = Promise.resolve();
      newItems.forEach(function (item) {
        chain = chain.then(function () {
          return decodeFile(item.file).then(function (r) {
            item.bitmap = r.bitmap; item.w = r.w; item.h = r.h; item.previewUrl = r.previewUrl;
            render();
            showToast("\u2713 " + t("loaded", "Loaded") + ": " + item.file.name);
            /* Auto-convert: direct Download appears, no Convert press needed. */
            return convertItem(item);
          }).catch(function () {
            if (!item.bitmap) {
              item.error = t("decodeError", "Could not read this file. It may be damaged or not a real image.");
            }
            render();
          });
        });
      });
      return chain.then(function () {
        var done = items.filter(function (i) { return i.output; }).length;
        if (done > 0) {
          setStatus(t("done", "Done. Your JPG files are ready to download."));
        } else if (!items.some(function (i) { return i.error; })) {
          setStatus("");
        }
        render();
      });
    }
    document.getElementById("open-btn").addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () { addFiles(input.files); input.value = ""; });
    replaceInput.addEventListener("change", function () {
      if (replaceInput.files.length) addFiles([replaceInput.files[0]], replaceIndex);
      replaceInput.value = "";
      replaceIndex = -1;
    });
    document.getElementById("sample-btn").addEventListener("click", function () {
      setStatus(t("loading", "Loading photos in your browser..."));
      fetch("/assets/sample.heic").then(function (r) { return r.blob(); }).then(function (blob) {
        return addFiles([new File([blob], "sample.heic", { type: "image/heic" })]);
      }).catch(function () { setStatus(t("decodeError", "Could not read this file.")); });
    });
    ["dragenter", "dragover"].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("drag"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("drag"); });
    });
    drop.addEventListener("drop", function (e) { addFiles(e.dataTransfer.files); });
    document.addEventListener("paste", function (e) {
      if (e.clipboardData && e.clipboardData.files.length) addFiles(e.clipboardData.files);
    });
    var settingsTimer = null;
    function settingsChanged() {
      /* Quality or size changed: re-convert automatically if photos are loaded. */
      if (!items.some(function (i) { return i.bitmap; })) return;
      clearTimeout(settingsTimer);
      settingsTimer = setTimeout(function () { convertAll(); }, 350);
    }
    if (quality && qualityVal) {
      quality.addEventListener("input", function () { qualityVal.textContent = quality.value + "%"; });
      quality.addEventListener("change", settingsChanged);
    }
    if (maxDim) maxDim.addEventListener("change", settingsChanged);
    /* Convert button re-converts with current settings. First conversion is automatic. */
    convertBtn.addEventListener("click", function () { convertAll(); });
    zipBtn.addEventListener("click", function () {
      var done = items.filter(function (i) { return i.output; });
      if (!done.length) return;
      var used = {};
      Promise.all(done.map(function (item) {
        return item.output.arrayBuffer().then(function (buf) {
          var name = jpgName(item.file.name);
          if (used[name]) {
            var n = 2;
            while (used[name.replace(/\.jpg$/, "-" + n + ".jpg")]) n++;
            name = name.replace(/\.jpg$/, "-" + n + ".jpg");
          }
          used[name] = true;
          return { name: name, bytes: new Uint8Array(buf) };
        });
      })).then(function (files) {
        var blob = makeZipBlob(files);
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "heic-to-jpg.zip";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      });
    });
    resetBtn.addEventListener("click", function () {
      items.forEach(function (item) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
      });
      items = [];
      setStatus("");
      render();
    });
    render();
  });
}
