"""Strict JSON parsing and the approved read-graph normalizations."""

import json
import re

TIMESTAMPS = {'startDate', 'endDate', 'startTime', 'endTime', 'registeredAt'}
LEGACY_UTC = re.compile(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?)(?:Z|[+]00:00)')


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f'Duplicate JSON object key: {key!r}')
        result[key] = value
    return result


def invalid_constant(value):
    raise ValueError(f'Invalid JSON constant: {value}')


def parse_json(raw):
    return json.loads(raw, object_pairs_hook=unique_object, parse_constant=invalid_constant)


def canonical(value, field=None, legacy=False):
    if isinstance(value, dict):
        return {key: canonical(member, key, legacy) for key, member in sorted(value.items())
                if not (legacy and key == 'lazyLoader')}
    if isinstance(value, list):
        members = [canonical(member, legacy=legacy) for member in value]
        return sorted(members, key=canonical_json) if field in ('sessions', 'registrations') else members
    if legacy and field in TIMESTAMPS and isinstance(value, str):
        utc = LEGACY_UTC.fullmatch(value)
        if utc:
            return utc[1]
    return value


def canonical_json(value):
    # JSON encoding keeps boolean and numeric values distinct, including inside arrays.
    return json.dumps(value, separators=(',', ':'), allow_nan=False)


if __name__ == '__main__':
    import sys

    actual, expected = parse_json(sys.stdin.buffer.read())
    if canonical_json(canonical(actual)) != canonical_json(canonical(expected)):
        sys.exit('HTTP body differs from the fixture graph')
