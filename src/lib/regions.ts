/** فهرست کشورهای Psiphon و Tor. بدون وابستگی سرور، برای کلاینت و سرور.
 *  کد "" یعنی «هر کشور». */
export interface RegionOpt {
  code: string;
  name: string;
}

const list = (pairs: [string, string][]): RegionOpt[] => pairs.map(([code, name]) => ({ code, name }));

export const PSI_REGIONS: RegionOpt[] = list([
  ["AT", "Austria"], ["AU", "Australia"], ["BE", "Belgium"], ["BG", "Bulgaria"], ["BR", "Brazil"],
  ["CA", "Canada"], ["CH", "Switzerland"], ["CZ", "Czechia"], ["DE", "Germany"], ["DK", "Denmark"],
  ["EE", "Estonia"], ["ES", "Spain"], ["FI", "Finland"], ["FR", "France"], ["GB", "United Kingdom"],
  ["ID", "Indonesia"], ["IE", "Ireland"], ["IN", "India"], ["IT", "Italy"], ["JP", "Japan"],
  ["LT", "Lithuania"], ["NL", "Netherlands"], ["NO", "Norway"], ["PL", "Poland"], ["RO", "Romania"],
  ["RS", "Serbia"], ["SE", "Sweden"], ["SG", "Singapore"], ["US", "United States"],
]);

export const TOR_REGIONS: RegionOpt[] = list([
  ["AT", "Austria"], ["AU", "Australia"], ["BE", "Belgium"], ["BG", "Bulgaria"], ["BR", "Brazil"],
  ["CA", "Canada"], ["CH", "Switzerland"], ["CZ", "Czechia"], ["DE", "Germany"], ["DK", "Denmark"],
  ["EE", "Estonia"], ["ES", "Spain"], ["FI", "Finland"], ["FR", "France"], ["GB", "United Kingdom"],
  ["HR", "Croatia"], ["HU", "Hungary"], ["IE", "Ireland"], ["IL", "Israel"], ["IN", "India"],
  ["IS", "Iceland"], ["IT", "Italy"], ["JP", "Japan"], ["LT", "Lithuania"], ["LU", "Luxembourg"],
  ["LV", "Latvia"], ["MD", "Moldova"], ["NL", "Netherlands"], ["NO", "Norway"], ["NZ", "New Zealand"],
  ["PL", "Poland"], ["PT", "Portugal"], ["RO", "Romania"], ["RS", "Serbia"], ["RU", "Russia"],
  ["SE", "Sweden"], ["SG", "Singapore"], ["SK", "Slovakia"], ["UA", "Ukraine"], ["US", "United States"],
  ["ZA", "South Africa"],
]);

export const PSI_REGION_CODES = PSI_REGIONS.map((r) => r.code);
export const TOR_REGION_CODES = TOR_REGIONS.map((r) => r.code);
