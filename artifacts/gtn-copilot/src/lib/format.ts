export function formatDollars(value: number): string {
  const isNegative = value < 0;
  const absoluteValue = Math.abs(value);
  
  let formatted = "";
  if (absoluteValue >= 1e9) {
    formatted = `$${(absoluteValue / 1e9).toFixed(2)}B`;
  } else if (absoluteValue >= 1e6) {
    formatted = `$${(absoluteValue / 1e6).toFixed(2)}M`;
  } else if (absoluteValue >= 1e3) {
    formatted = `$${(absoluteValue / 1e3).toFixed(2)}K`;
  } else {
    formatted = `$${absoluteValue.toFixed(0)}`;
  }

  return isNegative ? `-${formatted}` : formatted;
}

export function formatPercent(value: number): string {
  const isNegative = value < 0;
  const absoluteValue = Math.abs(value);
  const formatted = `${absoluteValue.toFixed(1)}%`;
  return isNegative ? `-${formatted}` : formatted;
}
