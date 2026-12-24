// Blocks framing of the consent page (a meta Content-Security-Policy cannot set frame-ancestors, and GitHub Pages cannot send headers).
if (window.top !== window.self) { document.documentElement.innerHTML = ""; }
