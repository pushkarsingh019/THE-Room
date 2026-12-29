// A window that one of you is showing. The room draws it itself, because the picture comes over the call and an
// activity's frame cannot reach the call: see src/client/SharedWindow.tsx. This page is here so that the drawer
// offers it and the server knows there is only ever one, and it is not normally seen.
document.getElementById("say")!.textContent = "A window one of you is showing hangs here.";
