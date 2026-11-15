export const markdownFixtures = {
    // 1. Headings hierarchy
    headings: `# Chapter 1: The Arrival\n\n## Section 1: The Harbor\n\n### Morning Fog`,

    // 2. Standard fiction dialogue and narrative paragraphs
    dialogue: `"We should turn back," Maria whispered, clutching her lantern.\n\n"There is no turning back now," replied Thorne. His boots sank into the damp earth as they pushed onward through the mist.`,

    // 3. Inline emphasis and code
    inlineStyles: `The ancient manuscript was written in **bold runes** and *delicate cursive*, interspersed with \`hexadecimal glyphs\` that defied explanation.`,

    // 4. Combined inline styles
    mixedInline: `The warning was clear: **DANGER: *DO NOT ENTER*** before the trail vanished into shadow.`,

    // 5. Blockquote dialogue / epistle
    blockquote: `> In the quiet hours before dawn, the city breathes its deepest secrets. To those who listen, even stone whispers.`,

    // 6. Bulleted list (inventory / outline)
    bulletList: `- Silver dagger\n- Rations for three days\n- Coded journal\n- Iron key`,

    // 7. Numbered list (procedural steps)
    numberedList: `1. Unseal the brass container.\n2. Light the cedar incense.\n3. Recite the incantation thrice.`,

    // 8. Scene divider (thematic fiction transition)
    sceneBreak: `The candle flickered out, plunging the chamber into utter darkness.\n\n---\n\nSunlight pierced the ruined stained glass when Julian finally opened his eyes.`,

    // 9. Complex combined fiction chapter
    complexChapter: `# Chapter 4: The Hollow Spire\n\nJulian checked his supplies before stepping across the threshold:\n\n- Brass compass\n- Map of the Sunken Citadel\n- **Flask of enchanted oil**\n\n> "Beware the echoes," the elder had warned. "They speak with voices you once loved."\n\nHe whispered the word \`lumos\` to ignite his torch. The darkness retreated, revealing a towering archway.\n\n---\n\nHours later, deep beneath the bedrock, he reached the second tier.\n\n## The Subterranean Vault\n\n1. First chamber: empty pedestals.\n2. Second chamber: the silver casket.\n\nThe lid creaked open smoothly.`,
};

export const plainTextFixtures = {
    simple: `Chapter One\n\nIt was a quiet morning in the valley. The wind moved through the pine needles with a soft murmur.`,
    multiline: `First line of dialogue.\nSecond line continued.\n\nThird paragraph indented with\ttabs and line breaks.`,
    specialChars: `Mathematical symbols: x < y and a > b & c == d.`,
};

export const edgeCases = {
    empty: ``,
    whitespaceOnly: `   \n\n   \t  \n`,
    singleLine: `Just a solitary line without trailing newlines.`,
    specialCharacters: `Dialogue with brackets & entities: <The Unknown> & "The Forgotten" are > ordinary mortals.`,
};
