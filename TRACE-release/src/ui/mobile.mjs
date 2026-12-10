const portraitPhone = matchMedia("(orientation: portrait) and (pointer: coarse) and (max-width: 700px)");
const guide = document.querySelector("#rotate-guide");

function updateOrientation() {
  if (portraitPhone.matches && !guide.open) guide.showModal();
  else if (!portraitPhone.matches && guide.open) guide.close();
}

guide.addEventListener("cancel", event => event.preventDefault());
portraitPhone.addEventListener("change", updateOrientation);
updateOrientation();
