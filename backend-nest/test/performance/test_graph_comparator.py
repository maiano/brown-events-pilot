import unittest

from graph_comparator import canonical, canonical_json, parse_json


class GraphComparatorTest(unittest.TestCase):
    def assert_different(self, actual, expected):
        self.assertNotEqual(canonical_json(canonical(actual)), canonical_json(canonical(expected)))

    def test_boolean_versus_number(self):
        for boolean, number in [(True, 1), (False, 0)]:
            with self.subTest(boolean=boolean):
                self.assert_different({'sessions': [{'id': boolean}]}, {'sessions': [{'id': number}]})

    def test_duplicate_keys(self):
        for raw in ['{"id":1,"id":1}', '{"sessions":[{"id":1,"id":2}]}']:
            with self.subTest(raw=raw), self.assertRaisesRegex(ValueError, 'Duplicate JSON object key'):
                parse_json(raw)

    def test_missing_and_extra_fields(self):
        self.assert_different({'id': 1}, {'id': 1, 'description': None})
        self.assert_different({'id': 1, 'extra': None}, {'id': 1})

    def test_incorrect_nested_relationship(self):
        self.assert_different({'sessions': [{'speaker': {'id': 2}}]}, {'sessions': [{'speaker': {'id': 3}}]})

    def test_lost_null_and_repeated_entity(self):
        expected = {'registrations': [None, None, {'id': 1}, {'id': 1}]}
        self.assert_different({'registrations': [None, {'id': 1}, {'id': 1}]}, expected)
        self.assert_different({'registrations': [None, None, {'id': 1}]}, expected)

    def test_approved_legacy_normalization(self):
        expected = {'sessions': [None, {'id': 1, 'startTime': '2026-12-10T10:00:00.123456'}]}
        legacy = {'sessions': [{'id': 1, 'lazyLoader': {}, 'startTime': '2026-12-10T10:00:00.123456Z'}, None]}
        self.assertEqual(canonical_json(canonical(expected)), canonical_json(canonical(legacy, legacy=True)))
        self.assert_different(expected, legacy)

    def test_root_order_is_significant(self):
        self.assert_different({'data': [{'id': 1}, {'id': 2}]}, {'data': [{'id': 2}, {'id': 1}]})


if __name__ == '__main__':
    unittest.main()
