function reconnect() {
  location.reload();
}
document.querySelector("button").addEventListener("click", reconnect);
window.addEventListener("online", reconnect, { once: true });
