"""Tests of the skill package and its scripts. Run: python -m unittest discover -s tests/skills"""
import contextlib
import copy
import importlib.util
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(REPO / "scripts"))

import package_skills  # noqa: E402
import skills_common as common  # noqa: E402
import sync_skills  # noqa: E402


def load(skill, script):
    path = common.DEFAULT_ROOT / skill / "scripts" / f"{script}.py"
    spec = importlib.util.spec_from_file_location(script, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


rooms = load("architectural-design", "check_rooms")
takeoff = load("quantity-surveying", "takeoff")
providers = load("ai-orchestration", "check_provider_config")
secrets_check = load("github-devops", "pre_commit_check")
snapshot = load("smart-engineer-core", "project_snapshot")
checks = load("testing-debugging", "run_checks")


def asset(skill, name):
    return json.loads((common.DEFAULT_ROOT / skill / "assets" / name).read_text("utf-8"))


def quiet(function, *args):
    buffer = io.StringIO()
    with contextlib.redirect_stdout(buffer), contextlib.redirect_stderr(buffer):
        code = function(*args)
    return code, buffer.getvalue()


class TempCase(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self.addCleanup(self._temp.cleanup)
        self.temp = Path(self._temp.name)

    def copy_skills(self):
        root = self.temp / "source"
        shutil.copytree(common.DEFAULT_ROOT, root,
                        ignore=shutil.ignore_patterns("__pycache__"))
        return root


class Validation(TempCase):
    def test_committed_skills_are_valid(self):
        self.assertEqual(common.validate_root(common.DEFAULT_ROOT), [])

    def broken(self, edit):
        root = self.copy_skills()
        edit(root / "backend-engineering")
        return "\n".join(common.validate_root(root))

    def rewrite(self, old, new):
        def edit(folder):
            path = folder / "SKILL.md"
            text = path.read_text("utf-8")
            self.assertIn(old, text)
            path.write_text(text.replace(old, new, 1), "utf-8")
        return edit

    def test_detects_each_kind_of_error(self):
        cases = {
            "SKILL.md is missing": lambda f: (f / "SKILL.md").unlink(),
            "differs from the folder": self.rewrite("name: backend-engineering", "name: other"),
            "description: required": self.rewrite("description:", "summary:"),
            "limit 200": self.rewrite('description: "', 'description: "' + "x" * 200),
            "invalid YAML|double-quoted|PyYAML": self.rewrite('description: "', "description: a: "),
            "missing file": self.rewrite("(references/backend-conventions.md)",
                                         "(references/none.md)"),
            "leaves the skill": self.rewrite("(references/backend-conventions.md)",
                                             "(../github-devops/SKILL.md)"),
            "not referenced": lambda f: (f / "references" / "extra.md").write_text("x", "utf-8"),
            "possible API key": lambda f: (f / "references" / "backend-conventions.md").write_text(
                "sk-" + "a1B2" * 8, "utf-8"),
        }
        for expected, edit in cases.items():
            with self.subTest(expected):
                shutil.rmtree(self.temp / "source", ignore_errors=True)
                self.assertRegex(self.broken(edit), expected)

    def test_detects_missing_and_duplicate_skills(self):
        root = self.copy_skills()
        shutil.rmtree(root / "github-devops" / "references")
        shutil.copytree(root / "backend-engineering", root / "backend-copy")
        shutil.rmtree(root / "testing-debugging")
        report = "\n".join(common.validate_root(root))
        for expected in ("expected skill is missing", "duplicate name", "not in the expected"):
            self.assertIn(expected, report)

    def test_minimal_parser_agrees_with_every_skill(self):
        for name in common.EXPECTED:
            text = (common.DEFAULT_ROOT / name / "SKILL.md").read_text("utf-8")
            block = text.split("---")[1].strip()
            self.assertEqual(common._minimal_yaml(block),
                             common.parse_frontmatter(text)[0], name)
        with self.assertRaises(ValueError):
            common._minimal_yaml("description: a: b")


class Packaging(TempCase):
    def test_zips_are_complete_independent_and_deterministic(self):
        first, second = self.temp / "one", self.temp / "two"
        for out in (first, second):
            errors, manifest = package_skills.package(common.DEFAULT_ROOT, out,
                                                      "2000-01-01T00:00:00Z")
            self.assertEqual(errors, [])
        self.assertEqual(len(manifest["skills"]), 10)
        for entry in manifest["skills"]:
            data = (first / entry["file"]).read_bytes()
            self.assertEqual(data, (second / entry["file"]).read_bytes())
            self.assertTrue({"name", "version", "built_at"} <= entry.keys())
            with zipfile.ZipFile(first / entry["file"]) as archive:
                self.assertIn(f"{entry['name']}/SKILL.md", archive.namelist())

    def test_invalid_source_builds_nothing(self):
        root = self.copy_skills()
        (root / "github-devops" / "SKILL.md").unlink()
        errors, _ = package_skills.package(root, self.temp / "out")
        self.assertTrue(errors)
        self.assertFalse((self.temp / "out").exists())

    def test_rejects_flat_zip(self):
        target = self.temp / "github-devops.zip"
        with zipfile.ZipFile(target, "w") as archive:
            archive.writestr("SKILL.md", "x")
        self.assertTrue(package_skills.verify_zip(target, "github-devops"))


class Sync(TempCase):
    def run_sync(self, *extra):
        return quiet(sync_skills.main, ["--target", str(self.temp / "home" / "skills"), *extra])

    def test_install_conflict_and_backup(self):
        target = self.temp / "home" / "skills"
        self.assertEqual(self.run_sync()[0], 1)
        self.assertFalse(target.exists(), "dry run must not write")
        self.assertEqual(self.run_sync("--apply")[0], 0)
        self.assertEqual(self.run_sync()[0], 0)
        (target / "mine").mkdir()
        edited = target / "github-devops" / "SKILL.md"
        edited.write_text(edited.read_text("utf-8") + "local edit\n", "utf-8")
        self.assertEqual(self.run_sync("--apply")[0], 2)
        self.assertIn("local edit", edited.read_text("utf-8"))
        self.assertEqual(self.run_sync("--apply", "--force")[0], 0)
        self.assertNotIn("local edit", edited.read_text("utf-8"))
        backups = list(target.parent.glob("skills-backup-*/github-devops/SKILL.md"))
        self.assertEqual(len(backups), 1)
        self.assertTrue((target / "mine").is_dir())

    def test_duplicate_name_in_target_is_a_conflict(self):
        target = self.temp / "home" / "skills"
        shutil.copytree(common.DEFAULT_ROOT / "github-devops", target / "old-copy")
        code, output = self.run_sync("--apply")
        self.assertEqual(code, 2)
        self.assertIn("already declares", output)
        self.assertFalse((target / "github-devops").exists())


class Rooms(unittest.TestCase):
    def setUp(self):
        self.layout = asset("architectural-design", "layout.example.json")
        self.rules = {"meta": {"source": "synthetic test", "date": "2000-01-01",
                               "jurisdiction": "none"},
                      "rooms": {k: {"min_area_m2": 10, "min_clear_width_mm": 3000}
                                for k in ("living", "bedroom")}}

    def codes(self):
        return {v["code"] for v in rooms.check(self.layout, self.rules)["violations"]}

    def test_pass_and_exact_area(self):
        result = rooms.check(self.layout, self.rules)
        self.assertEqual(result["status"], "pass")
        self.assertEqual([r["area_m2"] for r in result["rooms"]], [30.0, 15.2])

    def test_without_sourced_rules_is_incomplete(self):
        for rules in (None, asset("architectural-design", "rules.example.json")):
            self.assertEqual(rooms.check(self.layout, rules)["status"], "incomplete")

    def test_overlap_outside_and_minimums(self):
        self.layout["rooms"][1]["polygon"] = [[5000, 0], [11000, 0], [11000, 1000], [5000, 1000]]
        self.assertEqual(self.codes(), {"overlap", "outside_site", "area_below_minimum",
                                        "width_below_minimum"})
        overlap = rooms.check(self.layout, None)["violations"]
        self.assertEqual({v["code"]: v["area_mm2"] for v in overlap},
                         {"outside_site": 1_000_000, "overlap": 1_000_000})

    def test_touching_rooms_do_not_overlap_and_l_shape_area(self):
        self.layout["rooms"] = [
            {"id": "a", "type": "x", "polygon": [[0, 0], [4000, 0], [4000, 2000], [2000, 2000],
                                                 [2000, 4000], [0, 4000]]},
            {"id": "b", "type": "x", "polygon": [[2000, 2000], [4000, 2000], [4000, 4000],
                                                 [2000, 4000]]}]
        result = rooms.check(self.layout)
        self.assertEqual(result["violations"], [])
        self.assertEqual(result["rooms"][0]["area_m2"], 12.0)

    def test_invalid_input(self):
        for polygon in ([[0, 0], [10, 10], [10, 0], [0, 10]], [[0, 0], [10, 5], [0, 10]],
                        [[0.5, 0], [10, 0], [10, 10]]):
            layout = copy.deepcopy(self.layout)
            layout["rooms"][0]["polygon"] = polygon
            with self.assertRaises(rooms.InputError):
                rooms.check(layout)


class Takeoff(TempCase):
    def model(self):
        wall = {"id": "w1", "type": "wall", "levelId": "g", "locked": False,
                "approval": "approved", "start": {"x": 0, "y": 0}, "end": {"x": 3000, "y": 4000},
                "thicknessMm": 200, "heightMm": 3000}
        return {"schemaVersion": 4, "units": "mm",
                "site": {"boundary": [{"x": 0, "y": 0}, {"x": 10000, "y": 0},
                                      {"x": 10000, "y": 20000}, {"x": 0, "y": 20000}],
                         "northAngleDeg": None},
                "levels": [{"id": "g", "name": "=1+1", "elevationMm": 0}],
                "elements": [wall, {**wall, "id": "w2"}], "layers": [], "drawings": []}

    def test_quantities_are_exact_and_traceable(self):
        rows = {r["item"]: r for r in takeoff.takeoff(self.model())["rows"]}
        expected = {"wall_length_m": "10.000", "wall_face_area_m2": "30.000",
                    "wall_volume_m3": "6.000", "site_area_m2": "200.000",
                    "site_perimeter_m": "60.000"}
        self.assertEqual({k: v["net_quantity"] for k, v in rows.items()}, expected)
        self.assertEqual(rows["wall_volume_m3"]["sources"], ["w1", "w2"])
        self.assertIsNone(rows["wall_volume_m3"]["amount"])

    def test_current_model_version_with_axes_is_accepted(self):
        model = {**self.model(), "schemaVersion": 5, "axes": []}
        self.assertEqual(takeoff.takeoff(model)["rows"], takeoff.takeoff(self.model())["rows"])
        with self.assertRaises(takeoff.InputError):
            takeoff.takeoff({**self.model(), "schemaVersion": 8})

    def test_openings_are_counted_and_measured_but_not_deducted(self):
        def opening(id, kind, width, height, wall="w1"):
            return {"id": id, "type": kind, "wallId": wall, "locked": False, "offsetMm": 0, "widthMm": width,
                    "heightMm": height, "sillMm": 0, "hinge": "start", "swing": "left"}
        model = {**self.model(), "schemaVersion": 6, "axes": [], "openings": [
            opening("d1", "door", 900, 2100), opening("d2", "door", 1000, 2100, "w2"),
            opening("x1", "window", 1200, 1200)]}
        result = takeoff.takeoff(model)
        rows = {r["item"]: r for r in result["rows"]}
        self.assertEqual(rows["door_count"]["net_quantity"], "2.000")
        self.assertEqual(rows["door_area_m2"]["net_quantity"], "3.990")
        self.assertEqual(rows["window_count"]["net_quantity"], "1.000")
        self.assertEqual(rows["window_area_m2"]["net_quantity"], "1.440")
        self.assertEqual(rows["door_count"]["sources"], ["d1", "d2"])
        self.assertEqual(rows["wall_face_area_m2"]["net_quantity"], "30.000")  # walls stay gross
        self.assertIn("openings are counted and measured separately", " ".join(result["warnings"]))
        with self.assertRaises(takeoff.InputError):
            takeoff.takeoff({**model, "openings": [opening("d1", "door", 900, 2100, "nope")]})
        with self.assertRaises(takeoff.InputError):
            takeoff.takeoff({**model, "openings": [opening("d1", "door", 0, 2100)]})

    def test_cost_needs_sourced_rates(self):
        with self.assertRaises(takeoff.InputError):
            takeoff.takeoff(self.model(), asset("quantity-surveying", "rates.example.json"))
        rates = {"meta": {"currency": "TEST", "date": "2000-01-01", "source": "synthetic"},
                 "items": {"wall_volume_m3": {"unit_price": 100, "waste_factor": 0.05}}}
        result = takeoff.takeoff(self.model(), rates)
        self.assertEqual(result["partial_total"], "630.000")
        self.assertIn("some rows have no amount: price or waste factor missing",
                      result["warnings"])

    def test_command_line_writes_files_and_protects_inputs(self):
        model = self.temp / "model.json"
        model.write_text(json.dumps(self.model()), "utf-8")
        code, _ = quiet(takeoff.main, [str(model), "--csv", str(self.temp / "t.csv"),
                                       "--out", str(self.temp / "t.json")])
        self.assertEqual(code, 0)
        self.assertIn("'=1+1", (self.temp / "t.csv").read_text("utf-8-sig"))
        before = model.read_bytes()
        self.assertEqual(quiet(takeoff.main, [str(model), "--out", str(model)])[0], 2)
        self.assertEqual(model.read_bytes(), before)

    def test_golden_polygon_areas_match_the_product(self):
        golden = json.loads((REPO / "tests/golden/building_model.json").read_text("utf-8"))
        for case in golden["polygons"]:
            model = self.model()
            model["site"]["boundary"], model["elements"] = case["points"], []
            rows = {r["item"]: r["net_quantity"] for r in takeoff.takeoff(model)["rows"]}
            self.assertAlmostEqual(float(rows["site_area_m2"]),
                                   int(case["twiceAreaMm2"]) / 2e6, delta=0.001)
            self.assertAlmostEqual(float(rows["site_perimeter_m"]),
                                   case["perimeterMm"] / 1000, delta=0.001)


class Providers(unittest.TestCase):
    def setUp(self):
        self.config = asset("ai-orchestration", "providers.example.json")

    def errors(self, env=None):
        return "\n".join(providers.check(self.config, env)[0])

    def test_example_is_valid_and_disabled(self):
        self.assertEqual(self.errors(), "")
        self.assertFalse(any(p["enabled"] for p in self.config["providers"]))
        self.assertTrue(providers.check(self.config)[1], "warns that nothing is usable")

    def test_enabling_requires_configuration_and_region_check(self):
        self.config["providers"][0]["enabled"] = True
        report = self.errors()
        for expected in ("model is not configured", "region_policy_checked_on"):
            self.assertIn(expected, report)

    def test_missing_environment_variable(self):
        provider = self.config["providers"][1]
        provider.update(enabled=True, model="test-model", base_url="https://example.invalid")
        self.assertIn("is not set", self.errors(env={}))
        self.assertEqual(self.errors(env={"SE_AI_QWEN_API_KEY": "x"}), "")

    def test_rejects_secrets_and_unsafe_settings(self):
        fake = "sk-" + "a1B2" * 8
        self.config["providers"][0]["api_key"] = fake
        self.config["providers"][1]["base_url"] = "http://example.invalid"
        del self.config["routing"]["design_proposal"]["independent_validation"]
        report = self.errors()
        for expected in ("looks like an API key", "unknown field", "must use https",
                         "independent_validation"):
            self.assertIn(expected, report)
        self.assertNotIn(fake, report)


class Safety(TempCase):
    def test_secret_scan_reports_without_printing_the_value(self):
        fake = "sk-" + "a1B2" * 8
        (self.temp / "a.txt").write_text(fake, "utf-8")
        (self.temp / ".env").write_text("X=1", "utf-8")
        (self.temp / ".env.example").write_text("SE_SMTP_PASSWORD=\n", "utf-8")
        report = "\n".join(secrets_check.scan_files(self.temp,
                                                    ["a.txt", ".env", ".env.example"]))
        self.assertIn("a.txt:1", report)
        self.assertIn(".env: file type", report)
        self.assertNotIn(".env.example", report)
        self.assertNotIn(fake, report)

    def test_database_tests_are_not_run_without_permission(self):
        def api_step(allow, url):
            return [s for s in checks.plan(REPO, allow, {"SE_DATABASE_URL": url})
                    if s[0].startswith("backend API")][0]

        self.assertIsNone(api_step(False, "postgresql://h/app_test")[1])
        self.assertIsNone(api_step(True, "postgresql://h/production")[1])

    def test_snapshot_reads_the_repository(self):
        result = snapshot.snapshot(REPO)
        self.assertLessEqual({"building_model", "project_core", "user_management"},
                             set(result["backend_modules"]))
        self.assertTrue(result["documents"]["DEVELOPMENT_HANDOFF.md"])
        self.assertEqual(set(result["declared_libraries"]), set(snapshot.LIBRARIES))

    def test_declared_libraries_are_read_from_manifests(self):
        manifest = self.temp / "services" / "x" / "pyproject.toml"
        manifest.parent.mkdir(parents=True)
        manifest.write_text('dependencies = ["ezdxf>=1", "shapely"]', "utf-8")
        found = snapshot.declared_dependencies(self.temp)
        self.assertTrue(found["ezdxf"] and found["shapely"])
        self.assertFalse(found["three"])


class Scenarios(unittest.TestCase):
    """Checks the scenario file only; activation itself needs a model and is not tested here."""

    def test_scenarios_use_known_skills(self):
        data = json.loads((REPO / "tests/skills/scenarios.json").read_text("utf-8"))
        self.assertGreaterEqual(len(data["scenarios"]), 3)
        for item in data["scenarios"]:
            self.assertLessEqual(set(item["expected"] + item["allowed"]), set(common.EXPECTED))


class CommandLine(TempCase):
    def run_script(self, *args):
        return subprocess.run([sys.executable, *map(str, args)], cwd=self.temp,
                              capture_output=True, text=True, encoding="utf-8")

    def test_repository_tools_run_from_another_directory(self):
        scripts = REPO / "scripts"
        for command in ([scripts / "validate_skills.py"],
                        [scripts / "package_skills.py", "--out", self.temp / "zips"],
                        [scripts / "sync_skills.py"]):
            done = self.run_script(*command)
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)

    def test_extracted_zip_scripts_run_alone(self):
        package_skills.package(common.DEFAULT_ROOT, self.temp / "zips")
        with zipfile.ZipFile(self.temp / "zips" / "architectural-design.zip") as archive:
            archive.extractall(self.temp / "installed")
        base = self.temp / "installed" / "architectural-design"
        done = self.run_script(base / "scripts" / "check_rooms.py",
                               base / "assets" / "layout.example.json")
        self.assertEqual(done.returncode, 3, done.stderr)
        self.assertEqual(json.loads(done.stdout)["status"], "incomplete")


if __name__ == "__main__":
    unittest.main()
