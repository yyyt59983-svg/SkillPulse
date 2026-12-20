import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  branchesForDegree,
  DEGREES_BY_LEVEL,
  EDUCATION_LEVELS,
  formatCollegeValue,
  formatDegreeValue,
  LOCATION_COLLEGES,
  type EducationLevel,
} from '../lib/educationCatalog';

interface EducationPickerProps {
  onCollegeChange: (college: string) => void;
  onDegreeChange: (degree: string) => void;
}

const OTHER = '__other__';

export default function EducationPicker({ onCollegeChange, onDegreeChange }: EducationPickerProps) {
  const countries = useMemo(() => [...Object.keys(LOCATION_COLLEGES), OTHER], []);
  const [country, setCountry] = useState<string>('India');
  const [customCountry, setCustomCountry] = useState<string>('');

  const states = useMemo(() => {
    const map = LOCATION_COLLEGES[country];
    return map ? [...Object.keys(map), OTHER] : [OTHER];
  }, [country]);
  const [stateName, setStateName] = useState<string>('Karnataka');
  const [customState, setCustomState] = useState<string>('');

  const cities = useMemo(() => {
    const map = LOCATION_COLLEGES[country]?.[stateName];
    return map ? [...Object.keys(map), OTHER] : [OTHER];
  }, [country, stateName]);
  const [city, setCity] = useState<string>('Bengaluru');
  const [customCity, setCustomCity] = useState<string>('');

  const [collegeQuery, setCollegeQuery] = useState<string>('');
  const allColleges = useMemo(() => {
    const list = LOCATION_COLLEGES[country]?.[stateName]?.[city] ?? [];
    return [...list, OTHER];
  }, [country, stateName, city]);

  const filteredColleges = useMemo(() => {
    const needle = collegeQuery.trim().toLowerCase();
    if (!needle) return allColleges;
    const matches = allColleges.filter((item) => item === OTHER || item.toLowerCase().includes(needle));
    return matches;
  }, [allColleges, collegeQuery]);

  const [selectedCollege, setSelectedCollege] = useState<string>('');
  const [customCollege, setCustomCollege] = useState<string>('');

  const [level, setLevel] = useState<EducationLevel>('UG');
  const degreeOptions = useMemo(() => DEGREES_BY_LEVEL[level], [level]);
  const [selectedDegree, setSelectedDegree] = useState<string>('B.E.');
  const [customDegree, setCustomDegree] = useState<string>('');

  const branchOptions = useMemo(() => branchesForDegree(level, selectedDegree), [level, selectedDegree]);
  const [selectedBranch, setSelectedBranch] = useState<string>(branchOptions[0] ?? 'Other');
  const [customBranch, setCustomBranch] = useState<string>('');

  const effectiveCountry = country === OTHER ? customCountry : country;
  const effectiveState = stateName === OTHER ? customState : stateName;
  const effectiveCity = city === OTHER ? customCity : city;
  const effectiveCollege = selectedCollege === OTHER ? customCollege : selectedCollege;
  const effectiveDegree = selectedDegree === OTHER ? customDegree : selectedDegree;
  const effectiveBranch = selectedBranch === OTHER ? customBranch : selectedBranch;

  useEffect(() => {
    if (!effectiveCollege.trim()) {
      onCollegeChange('');
      return;
    }
    onCollegeChange(formatCollegeValue(effectiveCollege, effectiveCity, effectiveState, effectiveCountry));
  }, [effectiveCollege, effectiveCity, effectiveState, effectiveCountry, onCollegeChange]);

  useEffect(() => {
    if (!effectiveDegree.trim()) {
      onDegreeChange('');
      return;
    }
    onDegreeChange(formatDegreeValue(level, effectiveDegree, effectiveBranch));
  }, [level, effectiveDegree, effectiveBranch, onDegreeChange]);

  const handleCountryChange = (next: string) => {
    setCountry(next);
    setCollegeQuery('');
    const nextStates = LOCATION_COLLEGES[next] ? [...Object.keys(LOCATION_COLLEGES[next]), OTHER] : [OTHER];
    const firstState = nextStates[0] ?? OTHER;
    setStateName(firstState);
    const nextCities = LOCATION_COLLEGES[next]?.[firstState]
      ? [...Object.keys(LOCATION_COLLEGES[next][firstState]), OTHER]
      : [OTHER];
    const firstCity = nextCities[0] ?? OTHER;
    setCity(firstCity);
    const nextColleges = LOCATION_COLLEGES[next]?.[firstState]?.[firstCity] ?? [];
    setSelectedCollege(nextColleges.length === 0 ? OTHER : '');
  };

  const handleStateChange = (next: string) => {
    setStateName(next);
    setCollegeQuery('');
    const nextCities = LOCATION_COLLEGES[country]?.[next]
      ? [...Object.keys(LOCATION_COLLEGES[country][next]), OTHER]
      : [OTHER];
    const firstCity = nextCities[0] ?? OTHER;
    setCity(firstCity);
    const nextColleges = LOCATION_COLLEGES[country]?.[next]?.[firstCity] ?? [];
    setSelectedCollege(nextColleges.length === 0 ? OTHER : '');
  };

  const handleCityChange = (next: string) => {
    setCity(next);
    setCollegeQuery('');
    const nextColleges = LOCATION_COLLEGES[country]?.[stateName]?.[next] ?? [];
    setSelectedCollege(nextColleges.length === 0 ? OTHER : '');
  };

  const handleLevelChange = (next: EducationLevel) => {
    setLevel(next);
    const nextDegrees = DEGREES_BY_LEVEL[next];
    const firstDegree = nextDegrees[0] ?? OTHER;
    setSelectedDegree(firstDegree);
    const nextBranches = branchesForDegree(next, firstDegree);
    setSelectedBranch(nextBranches[0] ?? OTHER);
  };

  const handleDegreeChange = (next: string) => {
    setSelectedDegree(next);
    const nextBranches = branchesForDegree(level, next);
    if (!nextBranches.includes(selectedBranch)) {
      setSelectedBranch(nextBranches[0] ?? OTHER);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
      <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-500">Education & Location</p>

      {/* Country, State, City */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="edu-country" className="label">Country</label>
          <select id="edu-country" value={country} onChange={(e) => handleCountryChange(e.target.value)} className="input">
            {countries.map((item) => (
              <option key={item} value={item}>{item === OTHER ? 'Other country…' : item}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="edu-state" className="label">State / Region</label>
          <select id="edu-state" value={stateName} onChange={(e) => handleStateChange(e.target.value)} className="input">
            {states.map((item) => (
              <option key={item} value={item}>{item === OTHER ? 'Other state…' : item}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="edu-city" className="label">City</label>
          <select id="edu-city" value={city} onChange={(e) => handleCityChange(e.target.value)} className="input">
            {cities.map((item) => (
              <option key={item} value={item}>{item === OTHER ? 'Other city…' : item}</option>
            ))}
          </select>
        </div>
      </div>

      {(country === OTHER || stateName === OTHER || city === OTHER) && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {country === OTHER && (
            <input
              value={customCountry}
              onChange={(e) => setCustomCountry(e.target.value)}
              placeholder="Enter country"
              className="input"
              required
            />
          )}
          {stateName === OTHER && (
            <input
              value={customState}
              onChange={(e) => setCustomState(e.target.value)}
              placeholder="Enter state / region"
              className="input"
              required
            />
          )}
          {city === OTHER && (
            <input
              value={customCity}
              onChange={(e) => setCustomCity(e.target.value)}
              placeholder="Enter city"
              className="input"
              required
            />
          )}
        </div>
      )}

      {/* College / University selector */}
      <div className="space-y-2">
        <label htmlFor="edu-college" className="label">College / University</label>
        {allColleges.length > 6 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft" />
            <input
              type="text"
              value={collegeQuery}
              onChange={(e) => {
                const q = e.target.value;
                setCollegeQuery(q);
                const firstMatch = allColleges.find((item) => item !== OTHER && item.toLowerCase().includes(q.trim().toLowerCase()));
                if (q.trim() && firstMatch) setSelectedCollege(firstMatch);
              }}
              placeholder={`Search colleges in ${effectiveCity || 'this city'}…`}
              className="input !py-2 !pl-8 text-xs"
            />
          </div>
        )}
        <select
          id="edu-college"
          required
          value={selectedCollege}
          onChange={(e) => setSelectedCollege(e.target.value)}
          className="input"
        >
          <option value="">Select your college / university</option>
          {filteredColleges.map((item) => (
            <option key={item} value={item}>
              {item === OTHER ? 'Other (type college name)…' : item}
            </option>
          ))}
        </select>
        {selectedCollege === OTHER && (
          <input
            type="text"
            required
            value={customCollege}
            onChange={(e) => setCustomCollege(e.target.value)}
            placeholder="Enter your college or university name"
            className="input"
          />
        )}
      </div>

      {/* Education Level (UG/PG/etc.), Degree, Branch */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="edu-level" className="label">Degree level</label>
          <select id="edu-level" value={level} onChange={(e) => handleLevelChange(e.target.value as EducationLevel)} className="input">
            {EDUCATION_LEVELS.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="edu-degree" className="label">Degree</label>
          <select id="edu-degree" required value={selectedDegree} onChange={(e) => handleDegreeChange(e.target.value)} className="input">
            {degreeOptions.map((item) => (
              <option key={item} value={item}>{item === OTHER ? 'Other degree…' : item}</option>
            ))}
          </select>
        </div>
      </div>

      {selectedDegree === OTHER && (
        <input
          type="text"
          required
          value={customDegree}
          onChange={(e) => setCustomDegree(e.target.value)}
          placeholder="Enter degree name (e.g. B.Arch, MBBS)"
          className="input"
        />
      )}

      <div>
        <label htmlFor="edu-branch" className="label">Branch / Specialization</label>
        <select id="edu-branch" required value={selectedBranch} onChange={(e) => setSelectedBranch(e.target.value)} className="input">
          {branchOptions.map((item) => (
            <option key={item} value={item}>{item === OTHER ? 'Other branch…' : item}</option>
          ))}
        </select>
        {selectedBranch === OTHER && (
          <input
            type="text"
            required
            value={customBranch}
            onChange={(e) => setCustomBranch(e.target.value)}
            placeholder="Enter your branch or specialization"
            className="input mt-2"
          />
        )}
      </div>
    </div>
  );
}
