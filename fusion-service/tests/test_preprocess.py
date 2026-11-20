import cv2
import numpy as np
import pytest

from app.fusers import average_fuse
from app.preprocess import (
    SIZE, ImageTooLarge, MAX_BYTES, UnreadableImage, UnsupportedImage,
    decode_image, prepare_pair, recombine,
)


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
