const token = location.hash.slice(1);
if (/^[A-Za-z0-9]+$/.test(token)) {
  location.replace(document.body.dataset.signup + token);
} else {
  document.getElementById("invite-status").textContent =
    "This invite link is incomplete. Ask for a new one.";
}
