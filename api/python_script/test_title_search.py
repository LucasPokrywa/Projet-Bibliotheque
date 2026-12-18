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

    def test_alternative_pages(self, get):
        item = {"volumeInfo": {"title": "Germinal"}}
        get.return_value.json.side_effect = [
            {}, {"items": [item] * 40, "totalItems": 41}, {"items": [item]}]
        first = search("germnal", "", 0)
        self.assertTrue(first["more"])
        self.assertFalse(search("germnal", "", 40, first["alternative"])["more"])
        params = [call.kwargs["params"] for call in get.call_args_list]
        self.assertEqual([(p["q"], p["startIndex"]) for p in params],
                         [("intitle:germnal", 0), ("germnal", 0), ("germnal", 40)])

    def test_incomplete(self, get):
        get.return_value.json.return_value = {"items": [None, {"volumeInfo": {
            "title": "Roman", "authors": None, "publishedDate": "1998-06",
            "imageLinks": [], "industryIdentifiers": [None]}}]}
        book, = search("Roman", "", 0)["items"]
        self.assertEqual(book["authors"], [])
        self.assertEqual(book["publishedDate"], "1998-06")
        self.assertNotIn("thumbnail", book)

    def test_empty(self, get):
        get.return_value.json.return_value = {"totalItems": 0}
        self.assertEqual(search("absent", "", 0), {"items": [], "more": False, "alternative": True})
