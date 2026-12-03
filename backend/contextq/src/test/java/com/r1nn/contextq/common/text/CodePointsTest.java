package com.r1nn.contextq.common.text;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class CodePointsTest {

  @Test
  void nullAndShortValuesAreReturnedAsIs() {
    assertThat(CodePoints.truncate(null, 3)).isNull();
    assertThat(CodePoints.truncate("abc", 3)).isEqualTo("abc");
  }

  @Test
  void emojiCountsAsOneCharacter() {
    // 2 UTF-16 units each, so the UTF-16 length is over the limit but the character count is not
    assertThat(CodePoints.truncate("😀😀", 2)).isEqualTo("😀😀");
  }

  @Test
  void cutNeverSplitsASurrogatePair() {
    String cut = CodePoints.truncate("a".repeat(1999) + "😀b", 2000);

    assertThat(cut).isEqualTo("a".repeat(1999) + "😀");
    assertThat(Character.isHighSurrogate(cut.charAt(cut.length() - 1))).isFalse();
  }

  @Test
  void loneSurrogateIsFoundAnywhere() {
    assertThat(CodePoints.hasLoneSurrogate("\ud800 abc")).isTrue();
    assertThat(CodePoints.hasLoneSurrogate("abc \udc00")).isTrue();
    assertThat(CodePoints.hasLoneSurrogate("\udc00\ud800")).isTrue(); // reversed pair
    assertThat(CodePoints.hasLoneSurrogate("abc \ud800")).isTrue(); // high at the end
  }

  @Test
  void pairedSurrogatesAreNotLone() {
    assertThat(CodePoints.hasLoneSurrogate("😀 가 abc 😀")).isFalse();
    assertThat(CodePoints.hasLoneSurrogate("")).isFalse();
  }

  @Test
  void cutAtExactLimitKeepsLeadingCharacters() {
    assertThat(CodePoints.truncate("가나다라", 2)).isEqualTo("가나");
  }
}
