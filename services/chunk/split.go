package chunk

import "strings"

// maxChunkChars bounds a Chunk; longer heading sections are split on blank lines.
const maxChunkChars = 1500

// Split breaks markdown or plain text into Chunk texts: one per heading section
// (text before the first heading is its own section). Sections longer than
// maxChunkChars are packed by paragraph, each piece prefixed with its heading.
// Headings inside fenced code blocks are ignored.
func Split(text string) []string {
	var sections [][]string
	var cur []string
	inFence := false
	for _, line := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "```") {
			inFence = !inFence
		}
		if !inFence && isHeading(trimmed) && len(cur) > 0 {
			sections = append(sections, cur)
			cur = nil
		}
		cur = append(cur, line)
	}
	sections = append(sections, cur)

	var chunks []string
	for _, lines := range sections {
		body := strings.TrimSpace(strings.Join(lines, "\n"))
		if body == "" {
			continue
		}
		chunks = append(chunks, pack(body)...)
	}
	return chunks
}

func isHeading(line string) bool {
	hashes := len(line) - len(strings.TrimLeft(line, "#"))
	return hashes >= 1 && hashes <= 6 && len(line) > hashes && line[hashes] == ' '
}

// pack splits a section longer than maxChunkChars into paragraph groups,
// repeating the section's heading on every piece after the first.
func pack(section string) []string {
	if len(section) <= maxChunkChars {
		return []string{section}
	}
	heading := ""
	if first, _, _ := strings.Cut(section, "\n"); isHeading(first) {
		heading = first + "\n\n"
	}
	var pieces []string
	var b strings.Builder
	for _, para := range strings.Split(section, "\n\n") {
		para = strings.TrimSpace(para)
		if para == "" {
			continue
		}
		if b.Len() > 0 && b.Len()+len(para)+2 > maxChunkChars {
			pieces = append(pieces, b.String())
			b.Reset()
			if heading != "" && !strings.HasPrefix(para, heading[:len(heading)-2]) {
				b.WriteString(heading)
			}
		}
		if b.Len() > 0 && !strings.HasSuffix(b.String(), "\n\n") {
			b.WriteString("\n\n")
		}
		b.WriteString(para)
	}
	if b.Len() > 0 {
		pieces = append(pieces, b.String())
	}
	return pieces
}
