#!/bin/sh
# Compiles everything and runs each *Test class with assertions on.
set -e
out=$(mktemp -d)
javac -d "$out" $(find src -name '*.java')
for t in $(cd src/test/java && find . -name '*Test.java' | sed 's#^\./##; s#\.java$##; s#/#.#g'); do java -ea -cp "$out" "$t"; done
