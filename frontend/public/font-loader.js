// Turns the non-blocking font stylesheet on once it has loaded (kept as a file so the page's CSP, script-src 'self', allows it).
(function () {
  var links = document.querySelectorAll("link[data-swap]");
  for (var i = 0; i < links.length; i++) {
    (function (l) {
      if (l.sheet) l.media = "all";
      else l.addEventListener("load", function () { l.media = "all"; });
    })(links[i]);
  }
})();
