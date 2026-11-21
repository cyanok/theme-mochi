const labels = document.querySelector("#mc-resources")?.dataset ?? {};
export function t(key, ...values) {
  return (labels[key] ?? "").replace(/%([1-9])/g, (_, index) =>
    String(values[Number(index) - 1] ?? ""),
  );
}
