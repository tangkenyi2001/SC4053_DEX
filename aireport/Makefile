# AI Audit Report — build helpers
# latexmk auto-runs pdflatex + biber as needed.
MAIN = main

.PHONY: pdf watch clean

pdf:
	latexmk -pdf -interaction=nonstopmode -halt-on-error $(MAIN).tex

# Live rebuild on save
watch:
	latexmk -pdf -pvc -interaction=nonstopmode $(MAIN).tex

clean:
	latexmk -C
	rm -f $(MAIN).bbl $(MAIN).run.xml
