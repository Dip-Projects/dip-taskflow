-- Speeds the site- and month-scoped lookups used by /master/head-reports.
CREATE INDEX IF NOT EXISTS idx_dpr_reports_team_site_created
  ON public.dpr_reports (site, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_site_reports_team_site_created
  ON public.site_reports (site_name, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_wpr_reports_team_site_created
  ON public.wpr_reports (site_name, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_dpr_reports_team_site_month
  ON public.dpr_reports (site, date, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_site_reports_team_site_month
  ON public.site_reports (site_name, visit_date, created_at DESC, id ASC);

