from app.simple_check import needs_rewrite


def test_needs_rewrite_flags_numbers_units_and_length():
    assert needs_rewrite("Temperature 38.5 °C") is True
    assert needs_rewrite("Take 5 mg") is True
    assert needs_rewrite("ತಾಪಮಾನ ೩೮") is True
    long_text = " ".join(["word"] * 40)
    assert needs_rewrite(long_text) is True


def test_needs_rewrite_allows_short_plain_speech():
    assert needs_rewrite("Rest your leg. Shall I book Dr. Rao?") is False
