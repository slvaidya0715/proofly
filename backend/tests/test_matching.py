import json
from unittest.mock import MagicMock, patch

from app.services.ocr_matching import (
    ExtractedFields,
    GeminiVisionOCRProvider,
    HeuristicFallbackOCRProvider,
    ShipmentCandidate,
    score_candidate_match,
)


def test_exact_lr_and_invoice_match_scores_high() -> None:
    extracted = ExtractedFields(lr_number="LR-2026/001", invoice_number="INV 8842", receiver_name="Acme")
    candidate = ShipmentCandidate(
        shipment_id="ship-1",
        lr_number="LR2026001",
        invoice_number="INV-8842",
        customer_name="Acme Logistics Pvt Ltd",
    )
    result = score_candidate_match(extracted, candidate)
    assert result.score == 1.0
    assert "exact_lr_match" in result.signals
    assert "exact_invoice_match" in result.signals


def test_unrelated_candidate_scores_zero() -> None:
    extracted = ExtractedFields(lr_number="LR-999", invoice_number="INV-000")
    candidate = ShipmentCandidate(shipment_id="ship-2", lr_number="LR-111", invoice_number="INV-222")
    result = score_candidate_match(extracted, candidate)
    assert result.score == 0.0
    assert result.signals == {}


def test_heuristic_fallback_extracts_lr_and_invoice_from_filename_and_text() -> None:
    provider = HeuristicFallbackOCRProvider()
    pdf_like = b"%PDF-1.4 LR-BLR-08412 INV-2026-9910 GOODS RECEIVED 2026-12-19 Signed"
    extracted = provider.extract(pdf_like, "application/pdf", "pod_LR-BLR-08412.pdf")
    assert extracted.lr_number == "LR-BLR-08412"
    assert extracted.invoice_number == "INV-2026-9910"
    assert extracted.delivery_date == "2026-12-19"
    assert extracted.stamp_detected is True
    assert extracted.signature_detected is True
    assert extracted.model_version == "heuristic-fallback-v1"


def test_gemini_vision_ocr_parses_structured_json_response() -> None:
    mock_response = MagicMock()
    mock_response.raise_for_status.return_value = None
    mock_response.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": json.dumps(
                                {
                                    "lr_number": "LR-BLR-08412",
                                    "invoice_number": "INV-2026-9910",
                                    "delivery_date": "2026-12-19",
                                    "receiver_name": "R. Subramanian",
                                    "stamp_detected": True,
                                    "signature_detected": True,
                                    "shortage_or_damage": None,
                                    "raw_text": "LR-BLR-08412 INV-2026-9910 Received",
                                }
                            )
                        }
                    ]
                }
            }
        ]
    }

    with patch("app.services.ocr_matching.httpx.post", return_value=mock_response) as mocked_post:
        provider = GeminiVisionOCRProvider(api_key="test-key", model="gemini-2.5-flash")
        extracted = provider.extract(b"\x89PNG\r\n\x1a\nfake-image", "image/png", "challan.png")

    mocked_post.assert_called_once()
    assert extracted.lr_number == "LR-BLR-08412"
    assert extracted.invoice_number == "INV-2026-9910"
    assert extracted.receiver_name == "R. Subramanian"
    assert extracted.stamp_detected is True
    assert extracted.signature_detected is True
    assert extracted.model_version == "gemini:gemini-2.5-flash"


def test_gemini_vision_ocr_falls_back_gracefully_on_network_error() -> None:
    with patch("app.services.ocr_matching.httpx.post", side_effect=RuntimeError("API timeout")):
        provider = GeminiVisionOCRProvider(api_key="test-key", model="gemini-2.5-flash")
        extracted = provider.extract(b"fake-bytes", "image/jpeg", "LR-BLR-08412_INV-2026-9910.jpg")

    assert extracted.model_version == "heuristic-fallback-v1"
    assert extracted.lr_number == "LR-BLR-08412"


def test_local_rapidocr_reads_real_challan_png_image() -> None:
    import io
    from PIL import Image, ImageDraw, ImageFont
    from app.services.ocr_matching import LocalRapidOCRProvider

    img = Image.new("RGB", (900, 420), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 36)
    except OSError:
        font = ImageFont.load_default(size=32)

    draw.text((80, 40), "APEX FREIGHT LOGISTICS", fill=(0, 0, 0), font=font)
    draw.text((80, 120), "LR NO: LR-BLR-08412", fill=(0, 0, 0), font=font)
    draw.text((80, 200), "INVOICE: INV-2026-9910", fill=(0, 0, 0), font=font)
    draw.text((80, 280), "GOODS RECEIVED 2026-12-19", fill=(0, 0, 0), font=font)
    draw.text((80, 350), "Signed by Receiver", fill=(0, 0, 0), font=font)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    provider = LocalRapidOCRProvider()
    extracted = provider.extract(png_bytes, "image/png", "photo_upload.png")

    assert extracted.model_version == "rapidocr-onnx-v1"
    assert extracted.lr_number == "LR-BLR-08412"
    assert extracted.invoice_number == "INV-2026-9910"
    assert extracted.delivery_date == "2026-12-19"
    assert extracted.stamp_detected is True
    assert extracted.signature_detected is True
