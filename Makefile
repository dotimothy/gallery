VENV = .venv
PYTHON = $(VENV)/bin/python

.PHONY: all build install clean help dist deepclean

all: build

help:
	@echo "Gallery Build System Commands:"
	@echo "  make install  - Create virtual environment and install dependencies"
	@echo "  make build    - Build the site using the local environment"
	@echo "  make clean     - Remove build artifacts (thumbs, metadata, _site)"
	@echo "  make deepclean - Remove artifacts and the virtual environment"
	@echo "  make dist      - Prepare the _site directory for deployment"
	@echo "  make help      - Show this help message"

DIST_DIR = _site

build: $(VENV)
	$(PYTHON) prepareSite.py -n 25 -q 85

dist: $(VENV)
	rm -rf $(DIST_DIR)
	$(PYTHON) prepareSite.py -n 25 -q 85 --dist $(DIST_DIR)

install: $(VENV)

$(VENV): requirements.txt
	python -m pip install --upgrade pip
	python -m venv $(VENV)
	$(VENV)/bin/pip install -r requirements.txt
	touch $(VENV)

clean:
	rm -rf thumbs metadata $(DIST_DIR)

deepclean: clean
	rm -rf $(VENV)
