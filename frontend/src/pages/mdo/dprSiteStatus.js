export function buildSiteDprRows(sites, dates, reports, dateKey) {
  const normalizeSite = (site) => String(site || "").trim().toLowerCase();
  const knownSites = new Set(sites.map(normalizeSite));
  const periodDates = new Set(dates);
  const submittedBySite = new Map();

  (reports || []).forEach((report) => {
    const siteKey = normalizeSite(report.site);
    const day = dateKey(report.date);
    if (!knownSites.has(siteKey) || !periodDates.has(day)) return;

    const type = String(report.report_type || "").trim().toLowerCase();
    const slot = type === "morning" ? "morning" : "evening";
    if (!submittedBySite.has(siteKey)) submittedBySite.set(siteKey, new Map());
    const siteDays = submittedBySite.get(siteKey);
    if (!siteDays.has(day)) siteDays.set(day, { morning: false, evening: false });
    siteDays.get(day)[slot] = true;
  });

  return sites.map((site, index) => {
    const siteDays = submittedBySite.get(normalizeSite(site));
    return {
      srNo: index + 1,
      site,
      days: dates.map((day) => {
        const bucket = siteDays?.get(day);
        return {
          morning: bucket?.morning ? "DONE" : "PEND",
          evening: bucket?.evening ? "DONE" : "PEND",
        };
      }),
    };
  });
}
