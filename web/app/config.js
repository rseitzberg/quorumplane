// Settings for the signed-in app. "defaultProject" is the project used when the address has no
// ?project=. Now "personal" (go-live step 5); ?project=demo still opens the demo.
// "vapid" holds each project's PUBLIC push key (safe to publish); the private half lives only in
// that project's function secrets.
// "palette" is the whole color scheme in one word: inkblue, sage or teal; Settings overrides it (see theme.css).
window.QP = { mode: "app", palette: "inkblue", defaultProject: "personal", vapid: { demo: "BEUvxnKLE_DVkpYpyiK9hXCGaCna2ELnD8PmYHWNKOysD_ckywW8G0XusnuNixVgsRdsSMK1Jx928punRrkl0oY", personal: "" } };
