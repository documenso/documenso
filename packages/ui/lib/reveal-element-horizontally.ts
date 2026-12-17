// Scrolls only the given container so revealing an item inside an embedded iframe cannot move the host page.
export const revealElementHorizontally = ($container: Element, $target: Element) => {
  const targetBounds = $target.getBoundingClientRect();
  const containerBounds = $container.getBoundingClientRect();

  if (targetBounds.left < containerBounds.left) {
    $container.scrollBy({ left: targetBounds.left - containerBounds.left });
  } else if (targetBounds.right > containerBounds.right) {
    $container.scrollBy({ left: targetBounds.right - containerBounds.right });
  }
};
