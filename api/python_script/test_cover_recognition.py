import io
import json
import unittest
from unittest.mock import Mock, patch

import requests
from PIL import Image

from cover_recognition import best_match, gemini_book, main, match_cover_text, recognize_cover_text, resize_cover, verify_book


def volume(title, *authors):
    return {"volumeInfo": {"title": title, "authors": list(authors), "industryIdentifiers": ["ignored"]}}


class CoverRecognitionTests(unittest.TestCase):
    def test_resize_applies_orientation_and_strips_exif(self):
        content = io.BytesIO()
        original = Image.new("RGB", (1200, 600))
        exif = original.getexif()
        exif[274] = 6
        original.save(content, "JPEG", exif=exif)
        with Image.open(io.BytesIO(resize_cover(content.getvalue()))) as image:
            self.assertEqual(image.size, (256, 512))
            self.assertFalse(image.getexif())

    def test_rejects_bad_image_and_excessive_pixel_count(self):
        with self.assertRaises(OSError):
            resize_cover(b"not an image")
        content = io.BytesIO()
        Image.new("RGB", (5, 5)).save(content, "PNG")
        with patch("cover_recognition.MAX_PIXELS", 24):
            with self.assertRaises(ValueError):
                resize_cover(content.getvalue())

    @patch("cover_recognition.requests.post")
    def test_gemini_uses_structured_json_and_image_without_tools(self, post):
        book = {"title": "Le Petit Prince", "authors": ["Antoine de Saint-Exupéry"]}
        post.return_value.json.return_value = {"candidates": [{
            "content": {"parts": [{"text": json.dumps(book)}]},
        }]}
        self.assertEqual(gemini_book(b"jpeg", "test-key", "gemini-3.5-flash-lite"), book)
        args, kwargs = post.call_args
        self.assertTrue(args[0].endswith("gemini-3.5-flash-lite:generateContent"))
        self.assertEqual(kwargs["headers"]["x-goog-api-key"], "test-key")
        self.assertNotIn("tools", kwargs["json"])
        self.assertEqual(kwargs["json"]["contents"][0]["parts"][1]["inlineData"]["data"], "anBlZw==")
        self.assertEqual(kwargs["json"]["generationConfig"]["responseMimeType"], "application/json")

    def test_match_corrects_title_and_author_without_importing_isbn(self):
        book = {"title": "Le petit prnce", "authors": ["Antoine de Saint Exupery"]}
        items = [volume("Le Petit Prince", "André Maurois"), volume("Le Petit Prince", "Antoine de Saint-Exupéry")]
        self.assertEqual(best_match(book, items), {"title": "Le Petit Prince", "authors": ["Antoine de Saint-Exupéry"]})

    def test_rejects_uncertain_and_ambiguous_matches(self):
        book = {"title": "Les grandes aventures", "authors": ["Alice Martin"]}
        self.assertIsNone(best_match(book, [volume(book["title"], "Oscar Wilde")]))
        self.assertIsNone(best_match(book, [
            volume("Les grandes aventures 1", "Alice Martin"),
            volume("Les grandes aventures 2", "Alice Martin"),
        ]))

    def test_matches_text_with_both_title_and_author_across_lines(self):
        text = "ANTOINE DE SAINT EXUPERY\nLE PETIT\nPRINCE\nGALLIMARD"
        candidate = volume("Le Petit Prince", "Antoine de Saint-Exupéry")
        books = [candidate, candidate, volume("Le Petit Prince", "Oscar Wilde")]
        self.assertEqual(match_cover_text(text, books), {
            "title": "Le Petit Prince", "authors": ["Antoine de Saint-Exupéry"],
        })
        self.assertIsNone(match_cover_text("LE PETIT PRINCE", books))
        self.assertIsNone(match_cover_text(text, books + [volume("Prince", "Antoine de Saint-Exupéry")]))

    def test_text_mode_only_calls_google_books(self):
        description = {"text": "Le Petit Prince\nAntoine de Saint Exupéry", "query": "Le Petit Prince"}
        stdin = Mock(buffer=io.BytesIO(json.dumps(description).encode()))
        stdout = io.StringIO()
        with (
            patch.dict("os.environ", {"GOOGLE_BOOKS_API_KEY": "test-key"}, clear=True),
            patch("cover_recognition.sys.stdin", stdin),
            patch("cover_recognition.sys.stdout", stdout),
            patch("cover_recognition.gemini_book") as gemini,
            patch("cover_recognition.google_books", return_value=[volume("Le Petit Prince", "Antoine de Saint-Exupéry")]),
        ):
            self.assertEqual(recognize_cover_text(), 0)
        gemini.assert_not_called()
        result = json.loads(stdout.getvalue())
        self.assertTrue(result["verified"])
        self.assertIsNone(result["timings"]["imageToTextMs"])

    def test_text_mode_finds_schopenhauer_with_an_ocr_apostrophe_error(self):
        text = "Arthur Schopenhauer\nĽart d'avoir\ntoujours raison\n(Circé | Poche)"
        stdin = Mock(buffer=io.BytesIO(json.dumps({"text": text, "query": text}).encode()))
        stdout = io.StringIO()
        author = "Arthur Schopenhauer"
        title = "L’Art d’avoir toujours raison"
        candidates = [
            volume(f"{author}: {title}", author),
            volume(f"{title} (L’édition intégrale)", author),
            volume(title, author),
            volume("L'Art d'avoir toujours raison", author),
        ]
        with (
            patch.dict("os.environ", {"GOOGLE_BOOKS_API_KEY": "test-key"}, clear=True),
            patch("cover_recognition.sys.stdin", stdin),
            patch("cover_recognition.sys.stdout", stdout),
            patch("cover_recognition.google_books", return_value=candidates) as google_books,
        ):
            self.assertEqual(recognize_cover_text(), 0)
        self.assertEqual(google_books.call_args.args[0], "arthur schopenhauer l art d avoir toujours raison")
        self.assertEqual(json.loads(stdout.getvalue())["title"], title)

    @patch("cover_recognition.requests.get", side_effect=requests.Timeout)
    def test_google_books_timeout_leaves_the_result_unverified(self, _get: Mock):
        self.assertIsNone(verify_book({"title": "Le Petit Prince", "authors": ["Antoine de Saint-Exupéry"]}, "test-key"))

    def test_reports_separate_durations_and_marks_skipped_verification(self):
        book = {"title": "Le Petit Prince", "authors": ["Antoine de Saint-Exupéry"]}
        for key, expected_ms in [("test-key", 250), ("", None)]:
            with self.subTest(google_books_configured=bool(key)):
                stdin = Mock(buffer=io.BytesIO(b"photo"))
                stdout = io.StringIO()
                with (
                    patch.dict("os.environ", {"GEMINI_API_KEY": "test-key", "GOOGLE_BOOKS_API_KEY": key}, clear=True),
                    patch("cover_recognition.load_dotenv"),
                    patch("cover_recognition.sys.stdin", stdin),
                    patch("cover_recognition.sys.stdout", stdout),
                    patch("cover_recognition.resize_cover", return_value=b"jpeg"),
                    patch("cover_recognition.gemini_book", return_value=book),
                    patch("cover_recognition.verify_book", return_value=None) as verify,
                    patch("cover_recognition.perf_counter", side_effect=[1.0, 2.5, 3.0, 3.25]),
                ):
                    self.assertEqual(main(), 0)
                self.assertEqual(verify.call_count, int(bool(key)))
                self.assertEqual(json.loads(stdout.getvalue())["timings"], {
                    "imageToTextMs": 1500, "googleBooksMs": expected_ms,
                })
