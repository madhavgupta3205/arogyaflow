import base64

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import MAX_BODY, create_app
from app.preprocess import MAX_BYTES
from tests.conftest import png_declaring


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


def test_decompression_bomb_is_400_image_too_large(client, synthetic_pair, no_decode):
    r = post(client, png_declaring(20000, 20000), synthetic_pair[1], method="average")
    assert r.status_code == 400
    assert r.json()["error"] == {
        "code": "IMAGE_TOO_LARGE",
        "message": "mri: the image is 20000×20000 pixels; the limit is 4096×4096.",
    }


def test_part_over_10_mb_is_refused_before_it_is_read(client, synthetic_pair, monkeypatch):
    from starlette.datastructures import UploadFile

    reads = []
    real_read = UploadFile.read

    async def spy(self, size=-1):
        reads.append(size)
        return await real_read(self, size)

    monkeypatch.setattr(UploadFile, "read", spy)
    big = synthetic_pair[1] + b"\x00" * MAX_BYTES
    r = post(client, synthetic_pair[0], big, method="average")
    assert r.status_code == 400
    assert r.json()["error"] == {"code": "FILE_TOO_LARGE", "message": "pet: the file is larger than 10 MB."}
    assert len(reads) == 1 and reads[0] == MAX_BYTES + 1  # mri read with a cap; pet never read


def test_body_over_the_cap_is_413(client, synthetic_pair):
    huge = b"\x00" * (MAX_BODY + 1)
    r = post(client, huge, synthetic_pair[1], method="average")
    assert r.status_code == 413 and r.json()["error"]["code"] == "REQUEST_TOO_LARGE"


def test_non_square_pair_is_padded_not_stretched(client):
    # 400x200 white MRI and PET -> fused 256x256 with black bands top and bottom.
    mri = np.full((200, 400), 255, np.uint8)
    pet = np.full((200, 400, 3), 255, np.uint8)
    ok1, m = cv2.imencode(".png", mri)
    ok2, p = cv2.imencode(".png", pet)
    r = post(client, m.tobytes(), p.tobytes(), method="average")
    assert r.status_code == 200, r.text
    fused = decode_png(r.json()["fusedImageBase64"])
    assert fused.shape == (256, 256, 3)
    assert fused[:60].max() == 0 and fused[196:].max() == 0
    assert fused[128, 128].min() > 200


def test_streamed_body_without_length_stops_at_the_cap():
    import asyncio

    from app.main import BodyTooLarge, _limited

    chunks = [{"type": "http.request", "body": b"x" * 600, "more_body": True} for _ in range(3)]

    async def receive():
        return chunks.pop(0)

    async def run():
        r = _limited(receive, 1000)
        await r()
        with pytest.raises(BodyTooLarge):
            await r()
        assert len(chunks) == 1  # the rest is never pulled

    asyncio.run(run())
