import cv2
import numpy as np
import pytest

from app.fusers import average_fuse
from app.preprocess import (
    MAX_SIDE, SIZE, ImageDimensionsTooLarge, ImageTooLarge, MAX_BYTES, UnreadableImage,
    UnsupportedImage, decode_image, image_size, pad_to_square, prepare_pair, recombine,
)
from tests.conftest import jpeg_declaring, png_bytes, png_declaring


def test_prepare_pair_shapes_and_types(synthetic_pair):
    mri = decode_image(synthetic_pair[0], "mri", grayscale=True)
    pet = decode_image(synthetic_pair[1], "pet", grayscale=False)
    assert mri.shape == (200, 300) and pet.shape == (200, 300, 3)
    p = prepare_pair(mri, pet)
    assert p.mri.shape == (SIZE, SIZE) and p.mri.dtype == np.uint8
    assert p.pet_bgr.shape == (SIZE, SIZE, 3)
    assert p.pet_ycrcb.shape == (SIZE, SIZE, 3) and p.pet_ycrcb.dtype == np.uint8
    assert p.pet_y.shape == (SIZE, SIZE)


def test_pet_y_is_the_luminance_of_pet(synthetic_pair):
    pet = decode_image(synthetic_pair[1], "pet", grayscale=False)
    p = prepare_pair(np.zeros((10, 10), np.uint8), pet)
    gray = cv2.cvtColor(p.pet_bgr, cv2.COLOR_BGR2GRAY)
    assert np.abs(p.pet_y.astype(int) - gray).max() <= 1


def test_mri_colour_file_is_read_as_grayscale(synthetic_pair):
    mri = decode_image(synthetic_pair[1], "mri", grayscale=True)  # a colour PNG given as MRI
    assert mri.ndim == 2


def test_recombine_with_pet_y_gives_back_pet(synthetic_pair):
    pet = decode_image(synthetic_pair[1], "pet", grayscale=False)
    p = prepare_pair(np.zeros((SIZE, SIZE), np.uint8), pet)
    out = recombine(p.pet_y, p.pet_ycrcb)
    assert out.shape == (SIZE, SIZE, 3)
    assert np.abs(out.astype(int) - p.pet_bgr).max() <= 3  # YCrCb round-trip rounding


def test_recombine_keeps_pet_colour_channels():
    pet_ycrcb = np.dstack([np.full((4, 4), 100, np.uint8), np.full((4, 4), 170, np.uint8), np.full((4, 4), 90, np.uint8)])
    out = cv2.cvtColor(recombine(np.full((4, 4), 200, np.uint8), pet_ycrcb), cv2.COLOR_BGR2YCrCb)
    assert abs(int(out[0, 0, 0]) - 200) <= 2 and abs(int(out[0, 0, 1]) - 170) <= 2


def test_average_fuse_is_pixel_mean():
    a = np.array([[0, 255]], np.uint8)
    b = np.array([[100, 0]], np.uint8)
    assert average_fuse(a, b).tolist() == [[50, 128]]


@pytest.mark.parametrize("data,err", [
    (b"", UnreadableImage),
    (b"hello, not an image", UnsupportedImage),
    (b"%PDF-1.7\n...", UnsupportedImage),
    (b"\x89PNG\r\n\x1a\n" + b"\x00" * 64, UnreadableImage),
])
def test_bad_bytes_raise_clear_errors(data, err):
    with pytest.raises(err) as e:
        decode_image(data, "pet", grayscale=False)
    assert e.value.message.startswith("pet: ")


def test_too_large():
    with pytest.raises(ImageTooLarge):
        decode_image(b"\x89PNG\r\n\x1a\n" + b"\x00" * MAX_BYTES, "mri", grayscale=True)


# ---- Decompression-bomb guard: the header is read before decoding ----

def test_image_size_from_headers(synthetic_pair):
    assert image_size(synthetic_pair[0]) == (300, 200)
    ok, jpg = cv2.imencode(".jpg", np.zeros((120, 340, 3), np.uint8))
    assert image_size(jpg.tobytes()) == (340, 120)
    assert image_size(png_declaring(20000, 20000)) == (20000, 20000)
    assert image_size(jpeg_declaring(5000, 10)) == (5000, 10)
    assert image_size(b"\x89PNG\r\n\x1a\n" + b"\x01" * 100) is None  # no IHDR
    assert image_size(b"\xff\xd8\xff\xe0" + b"\x00" * 40) is None  # bad segment length


def test_png_declaring_20000_square_is_rejected_without_decoding(no_decode):
    bomb = png_declaring(20000, 20000)
    assert len(bomb) < 1024  # a small file...
    with pytest.raises(ImageDimensionsTooLarge) as e:  # ...refused from its header alone
        decode_image(bomb, "mri", grayscale=True)
    assert e.value.code == "IMAGE_TOO_LARGE"
    assert e.value.message == "mri: the image is 20000×20000 pixels; the limit is 4096×4096."


@pytest.mark.parametrize("data", [jpeg_declaring(MAX_SIDE + 1, 100), png_declaring(100, MAX_SIDE + 1)])
def test_one_side_over_the_limit_is_rejected(no_decode, data):
    with pytest.raises(ImageDimensionsTooLarge):
        decode_image(data, "pet", grayscale=False)


def test_exactly_the_limit_is_decoded():
    big = png_bytes(np.zeros((8, MAX_SIDE), np.uint8))
    assert decode_image(big, "mri", grayscale=True).shape == (8, MAX_SIDE)


# ---- Non-square images: padded to a square with black borders, never stretched ----

def test_pad_to_square_centres_on_black():
    img = np.full((200, 300), 255, np.uint8)
    sq = pad_to_square(img)
    assert sq.shape == (300, 300)
    assert (sq[:50] == 0).all() and (sq[250:] == 0).all() and (sq[50:250] == 255).all()

    tall = np.full((301, 100, 3), 200, np.uint8)  # odd difference, colour
    sq = pad_to_square(tall)
    assert sq.shape == (301, 301, 3)
    assert (sq[:, :100] == 0).all() and (sq[:, 100:200] == 200).all() and (sq[:, 200:] == 0).all()

    square = np.ones((64, 64), np.uint8)
    assert pad_to_square(square) is square


def test_prepare_pair_keeps_the_aspect_ratio():
    # A 400x200 white image -> 256x256 with the white band in rows 64..192 (not stretched).
    mri = np.full((200, 400), 255, np.uint8)
    pet = np.full((200, 400, 3), 255, np.uint8)
    p = prepare_pair(mri, pet)
    rows = np.where(p.mri.mean(axis=1) > 127)[0]
    assert rows.min() == 64 and rows.max() == 191
    assert (p.mri[:60] == 0).all() and (p.mri[196:] == 0).all()
    assert (p.pet_bgr[:60] == 0).all() and p.pet_bgr[128, 128].tolist() == [255, 255, 255]


def test_a_circle_stays_a_circle(synthetic_pair):
    mri = decode_image(synthetic_pair[0], "mri", grayscale=True)  # 300x200 ring
    ring = prepare_pair(mri, np.zeros((200, 300, 3), np.uint8)).mri > 127
    ys, xs = np.where(ring)
    h, w = ys.max() - ys.min(), xs.max() - xs.min()
    assert abs(h - w) <= 2
