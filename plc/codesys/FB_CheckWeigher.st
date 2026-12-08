(* =====================================================================
   AutoLine 360 - OLF-4 - FB_CheckWeigher
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: tare-out part of VirtualController.startWork() and
            VirtualController.weightControl() in controller.ts

   Called once per cycle (xEvaluate pulse) after the load cells settle.
   For each head with a filled bottle in the tare-out group:
     net = gross - tare - nominal cap mass
     outside +/- tolerance of nominal -> UNDERFILL / OVERFILL
   Bottles already rejected for cap or tare say nothing about the nozzle
   and are skipped for statistics and control.

   Weight control per nozzle (dead time handled with a generation number:
   a bottle only feeds back if it was filled with the current correction):
     in tolerance  -> average 3 samples, correct if |mean error| > 0.3 %, gain 0.5
     out of tolerance -> correct at once, gain 1.0
     correction clamped to +/- 6 %; reaching the clamp raises ALM-011 (HOLD)
   4 consecutive out-of-tolerance bottles on one nozzle raise ALM-010 (HOLD).
   ===================================================================== *)
FUNCTION_BLOCK FB_CheckWeigher
VAR_INPUT
    xEvaluate      : BOOL;                   (* pulse *)
    arGrossG       : ARRAY[1..4] OF REAL;
    stRecipe       : ST_Recipe;
    rFillTrimPct   : REAL;
    xWeightControl : BOOL;
END_VAR
VAR_IN_OUT
    astGroup       : ARRAY[1..4] OF ST_BottleRecord;   (* GVL_Line.astReg[G_TARE_OUT, *] *)
    astNozzle      : ARRAY[1..4] OF ST_Nozzle;
END_VAR
VAR_OUTPUT
    xConsecLimit   : BOOL;     (* pulse: ALM-010 *)
    xCorrLimit     : BOOL;     (* pulse: ALM-011 *)
    usiLimitHead   : USINT;
    axHoldNozzle   : ARRAY[1..4] OF BOOL;   (* pulse per head: nozzle needs inspection (PRG_Main latches it) *)
END_VAR
VAR
    h          : INT;
    k          : INT;
    rNominal   : REAL;
    rTarget    : REAL;
    rTol       : REAL;
    rNet       : REAL;
    rErrNom    : REAL;
    rErr       : REAL;
    xInTol     : BOOL;
    xPrior     : BOOL;
    lrDelta    : LREAL;
    rE         : REAL;
    rGain      : REAL;
    rSum       : REAL;
    xCorrect   : BOOL;
    rC         : REAL;
END_VAR

xConsecLimit := FALSE;
xCorrLimit := FALSE;
FOR h := 1 TO 4 DO axHoldNozzle[h] := FALSE; END_FOR;
IF NOT xEvaluate THEN RETURN; END_IF;

rNominal := stRecipe.rFillMl * stRecipe.rDensity;
rTarget := stRecipe.rFillMl * (1.0 + rFillTrimPct / 100.0) * stRecipe.rDensity;
rTol := stRecipe.rTolerancePct / 100.0;

FOR h := 1 TO 4 DO
    IF astGroup[h].xOccupied AND astGroup[h].xTareValid AND astGroup[h].xFilled
       AND arGrossG[h] >= GVL_Config.rLoadCellMinG AND arGrossG[h] <= GVL_Config.rLoadCellMaxG THEN
        astGroup[h].rGrossG := arGrossG[h];
        rNet := arGrossG[h] - astGroup[h].rTareG - stRecipe.rCapMassG;
        astGroup[h].rNetG := rNet;
        astGroup[h].xNetValid := TRUE;
        rErrNom := (rNet - rNominal) / rNominal;
        xInTol := ABS(rErrNom) <= rTol;
        xPrior := astGroup[h].eReject <> E_RejectReason.NONE;
        IF NOT xInTol AND NOT xPrior THEN
            IF rErrNom < 0 THEN
                astGroup[h].eReject := E_RejectReason.UNDERFILL;
            ELSE
                astGroup[h].eReject := E_RejectReason.OVERFILL;
            END_IF;
        END_IF;

        IF NOT xPrior THEN
            (* statistics (Welford) *)
            astNozzle[h].rLastNetG := rNet;
            astNozzle[h].udiN := astNozzle[h].udiN + 1;
            lrDelta := rNet - astNozzle[h].lrMean;
            astNozzle[h].lrMean := astNozzle[h].lrMean + lrDelta / UDINT_TO_LREAL(astNozzle[h].udiN);
            astNozzle[h].lrM2 := astNozzle[h].lrM2 + lrDelta * (rNet - astNozzle[h].lrMean);

            IF xInTol THEN
                astNozzle[h].uiConsecutiveRejects := 0;
            ELSE
                astNozzle[h].uiConsecutiveRejects := astNozzle[h].uiConsecutiveRejects + 1;
                IF astNozzle[h].uiConsecutiveRejects >= GVL_Config.uiConsecutiveRejectLimit THEN
                    axHoldNozzle[h] := TRUE;
                    xConsecLimit := TRUE;
                    usiLimitHead := INT_TO_USINT(h);
                END_IF;
            END_IF;

            (* closed-loop weight control *)
            IF xWeightControl AND astGroup[h].udiCorrGen = astNozzle[h].udiGeneration THEN
                rErr := (rNet - rTarget) / rTarget;
                xCorrect := FALSE;
                IF NOT xInTol THEN
                    rE := rErr; rGain := GVL_Config.rWcGainCoarse; xCorrect := TRUE;
                ELSE
                    astNozzle[h].usiBufN := astNozzle[h].usiBufN + 1;
                    astNozzle[h].arBuf[astNozzle[h].usiBufN] := rErr;
                    IF astNozzle[h].usiBufN >= GVL_Config.usiWcSamples THEN
                        rSum := 0.0;
                        FOR k := 1 TO GVL_Config.usiWcSamples DO rSum := rSum + astNozzle[h].arBuf[k]; END_FOR;
                        astNozzle[h].usiBufN := 0;
                        rE := rSum / USINT_TO_REAL(GVL_Config.usiWcSamples);
                        rGain := GVL_Config.rWcGainFine;
                        xCorrect := ABS(rE) > GVL_Config.rWcDeadband;
                    END_IF;
                END_IF;
                IF xCorrect THEN
                    rC := astNozzle[h].rCorrection / (1.0 + rGain * rE);
                    IF rC >= 1.0 + GVL_Config.rWcLimit THEN
                        rC := 1.0 + GVL_Config.rWcLimit;
                        axHoldNozzle[h] := TRUE; xCorrLimit := TRUE; usiLimitHead := INT_TO_USINT(h);
                    ELSIF rC <= 1.0 - GVL_Config.rWcLimit THEN
                        rC := 1.0 - GVL_Config.rWcLimit;
                        axHoldNozzle[h] := TRUE; xCorrLimit := TRUE; usiLimitHead := INT_TO_USINT(h);
                    END_IF;
                    astNozzle[h].rCorrection := rC;
                    astNozzle[h].udiGeneration := astNozzle[h].udiGeneration + 1;
                    astNozzle[h].usiBufN := 0;
                END_IF;
            END_IF;
        END_IF;
    END_IF;
END_FOR;
END_FUNCTION_BLOCK
