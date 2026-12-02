# Machine-Learning Intrusion Detection on CIC-IDS2017

A tuned Random Forest scores **F1 0.996** on a random split of CIC-IDS2017, but trained on Monday to Wednesday and tested on Thursday and Friday it falls to **F1 0.145 and catches 7.8% of attacks**.

| Test (Random Forest) | Result |
|---|---|
| Binary F1, random split (512,945 test flows) | 0.9960 [95% CI 0.9958 to 0.9963] |
| MCC, random split | 0.9953 |
| False-positive rate | 0.12% (497 of 427,769 benign flows) |
| Missed attacks | 178 of 85,176 |
| Multi-class macro-F1 (15 classes) | 0.854 (accuracy 0.998) |
| Binary F1, time-ordered (Mon to Wed, then Thu and Fri) | **0.1449** (recall 0.078) |
| Detection of an unseen family: DoS Hulk / DDoS / PortScan | 0.804 / 0.635 / **0.002** |
| Attack recall with noise of 0.25 x feature SD | 0.003 (from 0.998) |

**Live page:** https://itsashutoshpsingh.github.io/portfolio/live/ml-intrusion-detection-cicids2017/

![Animated walkthrough of the live page](media/demo.webp)

## How it works

```mermaid
flowchart LR
  D["CIC-IDS2017<br/>2,830,743 flows"] --> C["Clean<br/>266,021 duplicates removed"]
  C --> S["Splits<br/>random, time-ordered,<br/>unseen family"]
  S --> M["Models<br/>Random Forest and others"]
  M --> E["Scores<br/>F1 0.996 random split"]
  E --> X["Stress tests<br/>time split F1 0.14,<br/>noise breaks recall"]
```

## Screenshots

<p><img src="media/desktop.png" alt="Desktop view" width="70%"> <img src="media/phone.png" alt="Phone view" width="24%"></p>


## What this is

A technical report on machine-learning intrusion detection with the CIC-IDS2017 flow data, turned into a small repository:

- `docs/index.html`: one static page. The pipeline as a SOC lead would want it explained, a results explorer (pick a task and a model, see its metrics, its confusion matrix drawn as SVG, and a per-class view for attack attribution), the critical evaluation, and a 2026 update.
- `data/results.json`: every number, transcribed from the report's tables with the table or figure it came from.
- `tests/results.test.mjs`: checks the numbers against each other. Confusion matrices must sum to their stated support, metrics recomputed from each matrix must match the printed ones within rounding, and any mismatch must be flagged in `results.json`, not edited away.
- `results/summary.json`: the headline and key metrics in a fixed format.

The work covers two problems: telling benign from malicious flows, and naming the attack family (15 classes). It runs from folder selection and cleaning, through exploratory analysis and a comparison of four model families, to a tuned Random Forest and a set of robustness tests.

## The pipeline

1. **Data.** Eight daily CSVs from the `MachineLearningCVE` folder: 2,830,743 flows by 80 columns over five days. The folder that adds IP addresses, ports and timestamps was left out to avoid identifier leakage; PCAPs were not reprocessed.
2. **Cleaning.** Headers stripped, infinite rates set to missing and median-imputed, 266,021 exact duplicates and 8 constant columns removed: 2,564,722 flows by 70 features, 16.61% attack.
3. **Split.** Stratified 60/20/20: 1,538,833 train, 512,944 validation, 512,945 test. A separate time-ordered test trains on Monday to Wednesday and tests on Thursday and Friday.
4. **Models.** Logistic Regression, Random Forest, Hist Gradient Boosting and an MLP (64, 32) compared on validation. Random Forest chosen (100 trees, max depth 16, min samples split 10, sqrt features, balanced class weights) after a 3-fold randomised search. Boosting was 0.0001 F1 better, inside the confidence interval; the forest won on calibration, parallel training and explainable importances.
5. **Evaluation.** Test set scored once: MCC, PR-AUC, false-positive and false-negative rates, a cost-weighted threshold, alert budgets, per-class scores, and robustness probes.

## What the scores really mean

- **A random split measures interpolation.** CIC-IDS2017 stages each attack on its own day. Shuffled together, test flows look like training flows, and F1 is 0.996. Split by time, most Thursday and Friday attacks (web attacks, infiltration, botnet, port scan, most DDoS) were barely present in training, and F1 drops to 0.145 with recall 0.078. No tuning fixes that; it is a property of the split, not the model.
- **Unseen families slip through.** With one family withheld from training, the model still flags 80.4% of DoS Hulk and 63.5% of DDoS, which share volumetric patterns with other floods, but only 0.2% of PortScan.
- **Imbalance makes accuracy meaningless.** 83.39% of flows are benign, so a model that never alerts is 83% accurate. Multi-class accuracy is 0.998 while macro-F1 is 0.854. XSS (F1 0.376) and SQL injection (F1 0.364) are weak, and the rarest scores rest on 6 SQL injection and 3 Heartbleed test flows. Reviewing the top 5% of scored flows catches only 30.1% of attacks even at perfect precision, because attacks are 16.6% of traffic.
- **Dataset artefacts.** The traffic is from a controlled testbed where attacks separate cleanly, and the dataset has documented labelling errors. Destination port is one of the strongest features; where each attack targets a fixed service, that can be a lab shortcut rather than learned behaviour. Flows carry no payload, which is why the three HTTP web attacks blur together.
- **Leakage controls that hold up.** Identifier columns excluded, duplicates removed before splitting, scaling fitted inside the pipeline on training data only, test set scored once.
- **Brittle under perturbation.** Attack recall falls from 0.998 to 0.003 when Gaussian noise of 0.25 x each feature's standard deviation is added. The report itself notes this noise is unrealistic for heavy-tailed features, so treat it as an upper bound on fragility, not a measured evasion attack.

The report's own conclusion: the classifier meets the usual criteria on a random split, but fails the harder test of generalising to new days and new attacks. The listed fixes, in order, are training across more varied periods or continual learning, a signature layer with analyst feedback, targeted resampling or cost-sensitive weighting for rare classes, and adversarial monitoring before any deployment.

## Where the report disagrees with itself

The tests recompute what they can. These are flagged in `data/results.json`, not corrected:

- **Figure 6 v Table 13.** Two different binary confusion matrices. Figure 6 (TN 427,304, FP 465, FN 189, TP 84,987) gives precision 0.9946 and FPR 0.0011; only Table 13 (427,272 / 497 / 178 / 84,998) reproduces the printed metrics, so Table 13 is used.
- **Multi-class test set.** It has 769,417 flows: 30% of the cleaned data, with every class support 30% of its count. The binary work uses a 60/20/20 split with 512,945 test flows, so the multi-class model was scored on a different 70/30 hold-out that the report does not describe.
- **Youden's J** is printed as 0.9968; from the Table 13 counts it is 0.99675, which rounds to 0.9967.
- **Benign confusion.** The text says virtually no confusion enters the benign class. True by count, but Figure 11 shows the few Heartbleed, Infiltration and SQL injection misses going mostly to benign.
- **Cross-validation score.** The 0.9852 macro-F1 from tuning matches neither the binary test macro-F1 (0.9976) nor the multi-class one (0.854), and the report does not say which task it is for. Its SD of 0.0041 is the population SD; the sample SD would be 0.0050.
- Smaller slips: the split is written as train/test/validation while the figures make 512,944 validation and 512,945 test; "training at around 890,000 flows per second" sits under the heading Inference; Buczak and Guven is cited as 2016 in the text and 2015 in the references.

A note rather than an error: time-ordered F1 0.1449 with recall 0.078 is only possible if precision is at least 0.93. When the forest fires on later days it is almost always right; it just misses more than nine attacks in ten.

## 2026 update

Sources checked on 2 December 2026.

1. **CIC-IDS2017 labels have been corrected.** Engelen, Rimmer and Joosen, "Troubleshooting an Intrusion Detection Dataset: the CICIDS2017 Case Study" (IEEE Security and Privacy Workshops, 2021), found problems in traffic generation, flow construction, feature extraction and labelling, and reconstructed or relabelled more than 20% of the original traffic traces. All numbers here use the original labels. https://lirias.kuleuven.be/retrieve/713070
2. **The errors change detection results.** Lanvin et al., "Errors in the CICIDS2017 Dataset and the Significant Differences in Detection Performances It Makes" (CRiSIS 2022, Springer 2023), report packet misordering, packet duplication and attacks that were run but not labelled. https://link.springer.com/chapter/10.1007/978-3-031-31108-6_2
3. **The random-split trap is a known pitfall.** Arp et al., "Dos and Don'ts of Machine Learning in Computer Security" (USENIX Security 2022, Distinguished Paper), studied 30 papers from top security venues and found common design and evaluation pitfalls widespread, leading to unrealistic performance. https://www.usenix.org/conference/usenixsecurity22/presentation/arp
4. **Adversarial testing has a shared vocabulary.** NIST AI 100-2 E2025, "Adversarial Machine Learning: A Taxonomy and Terminology of Attacks and Mitigations" (March 2025), covers evasion and poisoning by attacker goals, capabilities and knowledge. A realistic evasion test of this detector would be framed that way rather than as random noise. https://csrc.nist.gov/pubs/ai/100/2/e2025/final
5. **Newer data from the same lab.** CICIoT2023 runs 33 attacks in 7 categories across 105 IoT devices, with IoT devices as both attackers and victims. https://www.unb.ca/cic/datasets/iotdataset-2023.html

## Limits

- **No code is shipped.** The original analysis ran in a scikit-learn notebook that is not part of this repository. Everything here is built from the written report; nothing was re-run. The dataset host could not be reached from the build environment, so the results were not reproduced.
- **Numbers are transcribed by hand** from the report's tables. The tests catch internal contradictions, not transcription errors that happen to stay consistent.
- **Only published numbers are drawn.** The 15-class confusion matrix exists in the report only as an unlabelled heatmap, so it is not redrawn. The per-class caught, missed and false-alarm counts on the page are recovered from printed precision, recall and support, and shown as ranges where rounding allows more than one whole number.
- All results are on the original CIC-IDS2017 labels, which are known to contain errors (see the 2026 update).

## Run the checks

Node 22 or later, no dependencies:

```sh
node --test                # 11 consistency checks on data/results.json
node scripts/embed.mjs     # copy data/results.json into docs/index.html after editing it
```

Open `docs/index.html` directly in a browser, or serve `docs/` with GitHub Pages.

## Licence

MIT, Ashutosh Pal Singh. Carlito font under the SIL Open Font Licence (`docs/fonts/LICENSE-carlito.txt`).
