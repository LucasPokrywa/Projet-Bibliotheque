import unittest
from unittest.mock import patch

from title_search import search


@patch("isbn_scrap.requests.get")
class TitleSearchTest(unittest.TestCase):
    def test_ranking(self, get):
        get.return_value.json.return_value = {"items": [
            {"volumeInfo": {"title": "Histoire de France"}},
            {"volumeInfo": {"title": "Germinal", "authors": ["Émile Zola"]}},
        ]}
        for query in ("Germinal", "germi", "germnal", "GÉRMINAL"):
            self.assertEqual(search(query, "", 0)["items"][0]["title"], "Germinal")

    def test_editions(self, get):
        get.return_value.json.return_value = {"items": [
            {"volumeInfo": {"title": "Germinal", "publisher": "A"}},
            {"volumeInfo": {"title": "Germinal", "publisher": "B", "authors": ["Émile Zola"],
                            "industryIdentifiers": [{"type": "ISBN_10", "identifier": "2070612759"}]}},
            {"volumeInfo": {}},
        ]}
        books = search("Germinal", "ZOLA", 40)["items"]
        params = get.call_args.kwargs["params"]
        self.assertEqual(params["q"], "intitle:germinal inauthor:zola")
        self.assertEqual(params["startIndex"], 40)
        self.assertEqual([book["publisher"] for book in books], ["B", "A"])
        self.assertEqual(books[0]["isbn10"], "2070612759")
        self.assertNotIn("isbn10", books[1])

    def test_empty(self, get):
        get.return_value.json.return_value = {"totalItems": 0}
        self.assertEqual(search("absent", "", 0), {"items": [], "more": False})
