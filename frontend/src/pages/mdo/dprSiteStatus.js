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

export function buildEngineerDprRows(sites, dates, rosterBySite, reports, dateKey) {
  const normalize = (value) => String(value || "").trim().toLowerCase();
  const peopleBySite = new Map(sites.map((site) => [normalize(site), new Map()]));
  const periodDates = new Set(dates);

  const addPerson = (siteKey, name, aliases = []) => {
    const cleanName = String(name || "").trim();
    if (!cleanName) return null;
    const people = peopleBySite.get(siteKey);
    const keys = new Set([cleanName, ...aliases].map(normalize).filter(Boolean));
    let person = [...people.values()].find((candidate) =>
      [...keys].some((key) => candidate.aliases.has(key))
    );
    if (!person) {
      person = { name: cleanName, aliases: new Set(), days: new Map() };
      people.set(normalize(cleanName), person);
    }
    keys.forEach((key) => person.aliases.add(key));
    return person;
  };

  sites.forEach((site) => {
    (rosterBySite.get(normalize(site)) || []).forEach((person) => {
      addPerson(normalize(site), person.name, person.aliases || []);
    });
  });

  (reports || []).forEach((report) => {
    const siteKey = normalize(report.site);
    const day = dateKey(report.date);
    const engineer = String(report.engineer || "").trim();
    if (!peopleBySite.has(siteKey) || !periodDates.has(day) || !engineer) return;

    const reportKey = normalize(engineer);
    const people = peopleBySite.get(siteKey);
    const person =
      [...people.values()].find((candidate) => candidate.aliases.has(reportKey)) ||
      addPerson(siteKey, engineer);
    if (!person) return;

    const type = String(report.report_type || "").trim().toLowerCase();
    const slot = type === "morning" ? "morning" : "evening";
    if (!person.days.has(day)) person.days.set(day, { morning: false, evening: false });
    person.days.get(day)[slot] = true;
  });

  let srNo = 0;
  return sites.flatMap((site) =>
    [...(peopleBySite.get(normalize(site)) || new Map()).values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((person) => ({
        srNo: ++srNo,
        site,
        engineer: person.name,
        days: dates.map((day) => {
          const bucket = person.days.get(day);
          return {
            morning: bucket?.morning ? "DONE" : "PEND",
            evening: bucket?.evening ? "DONE" : "PEND",
          };
        }),
      }))
  );
}
