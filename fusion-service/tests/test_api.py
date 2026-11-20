import base64

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import create_app


class FakeFuser:
    name = "fake-model"
    device = "cpu"

    def __init__(self):
        self.calls = 0

    def fuse(self, mri, pet_y):
        self.calls += 1
        return np.maximum(mri, pet_y)


@pytest.fixture
def client():
    with TestClient(create_app(lambda: None)) as c:
        yield c


def post(c, mri, pet, method=None):
    data = {"method": method} if method is not None else {}
    return c.post("/fuse", files={"mri": ("m.png", mri, "image/png"), "pet": ("p.png", pet, "image/png")}, data=data)


def decode_png(b64: str) -> np.ndarray:
    raw = base64.b64decode(b64)
    assert raw.startswith(b"\x89PNG")
    return cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_UNCHANGED)


def test_health_without_model(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["model"] is None and body["device"] in ("mps", "cpu")


def test_health_with_model():
    with TestClient(create_app(FakeFuser)) as c:
        assert c.get("/health").json() == {"ok": True, "model": "fake-model", "device": "cpu"}


def test_fuse_average_synthetic(client, synthetic_pair):
    r = post(client, *synthetic_pair, method="average")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["method"] == "average" and body["model"] == "average"
    assert isinstance(body["ms"], int) and body["ms"] >= 0
    assert set(body["metrics"]) == {"entropy", "ssim", "mutualInformation", "qabf"}
    img = decode_png(body["fusedImageBase64"])
    assert img.shape == (256, 256, 3)


def test_fuse_average_dataset_pair(client, dataset_pair):
    if dataset_pair is None:
        pytest.skip("datasets/fusion not downloaded (fusion-service/scripts/download_dataset.sh)")
    body = post(client, *dataset_pair, method="average").json()
    m = body["metrics"]
    assert 0 < m["entropy"] <= 8 and 0 < m["ssim"] <= 1 and m["mutualInformation"] > 0 and 0 < m["qabf"] <= 1
    assert decode_png(body["fusedImageBase64"]).shape == (256, 256, 3)


def test_fuse_model_uses_loaded_model_and_is_default_method(synthetic_pair):
    fake = FakeFuser()
    with TestClient(create_app(lambda: fake)) as c:
        r = post(c, *synthetic_pair)  # no method -> model
    assert r.status_code == 200 and r.json()["method"] == "model" and r.json()["model"] == "fake-model"
    assert fake.calls == 1


def test_fuse_model_when_not_loaded_is_503(client, synthetic_pair):
    r = post(client, *synthetic_pair, method="model")
    assert r.status_code == 503 and r.json()["error"]["code"] == "MODEL_NOT_LOADED"


@pytest.mark.parametrize("bad,code", [
    (b"just some text", "UNSUPPORTED_TYPE"),
    (b"%PDF-1.4 fake pdf", "UNSUPPORTED_TYPE"),
    (b"\x89PNG\r\n\x1a\n" + b"\x01" * 100, "UNREADABLE_IMAGE"),
    (b"\xff\xd8\xff\xe0" + b"\x00" * 40, "UNREADABLE_IMAGE"),
])
def test_bad_pet_is_400_with_clear_message(client, synthetic_pair, bad, code):
    r = post(client, synthetic_pair[0], bad, method="average")
    assert r.status_code == 400
    err = r.json()["error"]
    assert err["code"] == code and err["message"].startswith("pet: ")


def test_bad_mri_named_in_message(client, synthetic_pair):
    r = post(client, b"GIF89a....", synthetic_pair[1], method="average")
    assert r.status_code == 400 and r.json()["error"]["message"].startswith("mri: ")


def test_missing_file_is_400(client, synthetic_pair):
    r = client.post("/fuse", files={"mri": ("m.png", synthetic_pair[0], "image/png")}, data={"method": "average"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "MISSING_FILE"
    assert "pet" in r.json()["error"]["message"]


def test_not_multipart_is_400(client):
    r = client.post("/fuse", json={"mri": "x"})
    assert r.status_code == 400


def test_bad_method_is_400(client, synthetic_pair):
    r = post(client, *synthetic_pair, method="max")
    assert r.status_code == 400 and r.json()["error"]["code"] == "BAD_METHOD"
