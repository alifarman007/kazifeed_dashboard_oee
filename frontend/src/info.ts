// Per-card explanations. `requirement` is the client's own annotation text
// from client_given_files/Dashboard.odg (lightly edited for grammar only);
// `impl` explains how this dashboard realizes it on the VSCADA data.

export interface InfoEntry {
  title: string
  requirement: string[]
  impl?: string
}

export const INFO: Record<string, InfoEntry> = {
  filters: {
    title: 'Filters & quick selections',
    requirement: [
      'Selectable aggregation level: daily / monthly / quarterly / yearly basis.',
      'Quick filters for last 7 or 15 days, last 30 days, this month, this quarter, this year etc.',
      'Interactive filters for: Shift, SKU, Date range.',
      'Alarm generation, quick notes and settings of different parameters.',
    ],
    impl:
      'Shift times and model parameters (ideal cycle, stop threshold, dosing tolerance, planned breaks) are set in backend/config.json. The bell icon shows the latest SCADA alarms. Quick notes would need operator data entry, which the SCADA does not capture today.',
  },
  live: {
    title: 'Live production status',
    requirement: [
      'Production running indicator for the current moment (mockup: "Production Running for last 29 minutes").',
      'Running order / demand progress against the plan.',
    ],
    impl:
      'State is derived from the time since the last completed batch (stopped when it exceeds the stop threshold). Order progress comes live from the SCADA Demand table.',
  },
  oee: {
    title: 'OEE for the selected period',
    requirement: [
      'Visualization of OEE for the selected shift and selected time period.',
      'Availability, Performance and Quality percentage for the whole shift, as well as hourly representation (in the vertical bar chart) of availability, performance and quality once each of the horizontal bars gets clicked — dynamically linked to the horizontal percentage bar.',
    ],
    impl:
      'Availability comes from gaps between batch completions (a gap over the stop threshold counts as a stop). Performance compares actual batch count to the ideal cycle time. Quality is dosing accuracy (actual vs target kg) — the SCADA records no reject/rework data, so this is a proxy.',
  },
  hourly: {
    title: 'Hourly availability / performance / quality',
    requirement: [
      'Hourly representation (vertical bar chart) of availability, performance and quality — switched by clicking the corresponding horizontal bar, dynamically linked.',
    ],
    impl: 'Click Availability, Performance or Quality on the left card to switch the metric shown here. Buckets switch to daily automatically for windows longer than 3 days.',
  },
  timeline: {
    title: 'Shift timeline',
    requirement: [
      "Visualization of the whole shift's time from start to finish in detail, including all SKU during the shift. Color meanings:",
      'Yellow — planned break time.',
      'Green — production running time.',
      'Red — machine downtime.',
      'Silver — no reason (when the user doesn’t give input of the reason).',
    ],
    impl:
      'Red stops are those with SCADA alarms recorded during the gap; silver stops have no alarm and no operator reason (the SCADA has no reason-entry today). Planned breaks appear once configured in backend/config.json.',
  },
  sku: {
    title: 'SKU-wise production',
    requirement: [
      'SKU-wise total, good and bad production, as well as running SKU production hours.',
      'SKU-wise side-by-side OEE and production speed comparison for the whole shift.',
    ],
    impl:
      '"Good" batches are within the dosing tolerance; "out-of-tol" batches exceed it. True reject counts do not exist in the SCADA. Cycle is the median completion-to-completion time.',
  },
  skucompare: {
    title: 'SKU side-by-side comparison',
    requirement: [
      'SKU-wise side-by-side OEE comparison for the whole shift (mockup: grouped bars per SKU with the availability / performance / quality legend).',
    ],
    impl:
      'Accuracy (quality) and performance are per-SKU; availability is a property of the whole line, not of one SKU, so it is shown in the OEE card instead of per SKU.',
  },
  speed: {
    title: 'Production speed comparison',
    requirement: [
      'SKU-wise production speed comparison across the shift (mockup: step line of speed over time, colored by the running SKU).',
    ],
    impl: 'Each SKU is its own step line of tonnes produced per hour (daily for long windows), matching the mockup form.',
  },
  waterfall: {
    title: 'Time accounting',
    requirement: [
      'Visualization of total available time: potential production time and unavoidable loss; planned production time and scheduled losses; run time and availability loss; net runtime and performance loss; fully productive time and quality loss.',
      'Example of unavoidable loss: govt. holiday, weekend etc.',
      'Example of schedule loss: meal break, prayer break etc.',
      'Example of availability loss: unplanned losses like equipment failures, material shortages etc.',
      'Example of performance loss: machine slow cycle, small stops etc.',
      'Example of quality loss: more units for rework.',
    ],
    impl:
      'Unavoidable losses and scheduled breaks are zero until the holiday/break calendar is configured in backend/config.json. Quality loss is the dosing-deviation proxy.',
  },
  losses: {
    title: 'Loss analysis',
    requirement: [
      'Visualization of loss categories during the selected time period.',
      'Once clicked on one of the horizontal loss category bars, the vertical bar chart will represent breakdown duration on an hourly basis for that selected loss category.',
      'User can select among all losses, loss category and loss subcategory as needed.',
    ],
    impl:
      'Loss durations are the stop minutes attributed to the alarms seen during each stop (the SCADA stores no per-alarm durations). "Category" groups by fault family, "Equipment" by machine tag — the closest available equivalent of loss sub-categories.',
  },
  breakdown: {
    title: 'Loss breakdown by hour',
    requirement: [
      'Vertical bar chart representing breakdown duration on an hourly basis for the loss selected in the horizontal chart.',
    ],
  },
  table: {
    title: 'Loss detail list',
    requirement: [
      'Detail list of loss, loss categories and loss sub-categories according to the preset reason code.',
      'Start time, end time and duration of the loss are also mentioned in the list.',
      'User can export this report as needed.',
    ],
    impl:
      'Reason codes are the SCADA alarm codes. Stops without any alarm appear as "No reason recorded" — operator reason entry does not exist in the current SCADA.',
  },
  input: {
    title: 'Downtime reason input',
    requirement: [
      'The shift timeline’s silver colour means “no reason (when the user doesn’t give input of the reason)” — i.e. the client expects operators to enter reasons for stops.',
      'Filters: alarm generation, quick notes and settings of different parameters.',
      'Loss detail list according to the preset reason code: loss, loss category, loss sub-category, site reason.',
    ],
    impl:
      'Pick a stop, choose a suggested reason (or “Other” and type one), adjust the loss classification if needed, add a note, save. This is a browser-only preview — entries are kept in localStorage until the server-side reason table and API are built.',
  },
  report: {
    title: 'Comprehensive reporting',
    requirement: [
      'Comprehensive report will have overall analysis for the selected timeframe, such as side-by-side trend analysis between shifts, SKU, OEE report, loss categories, OEE by shifts and etc.',
    ],
  },
  shifttrend: {
    title: 'Trends by shift',
    requirement: [
      'Side-by-side trend analysis between shifts — OEE by shift, availability by shift, performance by shift, quality by shift (mockup: four small line charts).',
    ],
    impl: 'Shown for windows up to 45 days. Shift hours are configured in backend/config.json.',
  },
  pareto: {
    title: 'Loss Pareto',
    requirement: [
      'Loss categories ranked by impact with cumulative share (mockup: Pareto chart with cumulative % line).',
    ],
    impl: 'Bars are each loss’s share of total stop time; the line is the cumulative share — both on one 0–100% axis.',
  },
}
