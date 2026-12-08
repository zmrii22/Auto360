(* =====================================================================
   AutoLine 360 - FB_ConveyorDrive
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.writeOutputs() (drive part) and the stall
   TON in VirtualController.scan() (packages/controller/src/controller.ts).

   Run command and speed reference per machine state:
     RUNNING  : run, reference = accepted setpoint
     STOPPING : controlled stop, reference 0, run kept until standstill
     IDLE     : manual conveyor jog only (MANUAL, permissives, time-bounded)
     PRECHECK / FAULT : off, reference 0
   Ramp rates live in the drive (VFD parameters), not in this block.
   Stall: RUNNING, run commanded and actual < ratio * reference for
   tStallDetect -> xStallDetected pulse (ALM-005).
   ===================================================================== *)

FUNCTION_BLOCK FB_ConveyorDrive
VAR_INPUT
    eState         : E_MachineState;
    xManualMode    : BOOL;
    xJogRequest    : BOOL;     (* one-scan HMI request *)
    xJogPermitted  : BOOL;     (* E-stop, guard, air healthy and IDLE *)
    xDriveReady    : BOOL;
    xDriveFault    : BOOL;
    rSetpoint      : REAL;     (* m/s, already range-checked *)
    rActualSpeed   : REAL;     (* m/s *)
END_VAR
VAR_OUTPUT
    xRun           : BOOL;
    rSpeedRef      : REAL;
    xStallDetected : BOOL;     (* one-scan pulse on detection *)
    xAtStandstill  : BOOL;
END_VAR
VAR
    tonStall       : TON;
    xStallLatched  : BOOL;
    tJogRemaining  : TIME;
    xRunPrev       : BOOL;
    rRefPrev       : REAL;
END_VAR

xAtStandstill := rActualSpeed <= GVL_Config.rStandstillSpeed;

(* Stall supervision uses last scan's command, as the TS model does. *)
tonStall(
    IN := eState = E_MachineState.ST_RUNNING AND xRunPrev AND rRefPrev > 0.0
          AND rActualSpeed < rRefPrev * GVL_Config.rStallSpeedRatio,
    PT := GVL_Config.tStallDetect);
xStallDetected := tonStall.Q AND NOT xStallLatched;
IF tonStall.Q THEN
    xStallLatched := TRUE;
END_IF;
IF eState = E_MachineState.ST_FAULT THEN
    tJogRemaining := T#0MS;
END_IF;

xRun := FALSE;
rSpeedRef := 0.0;

CASE eState OF
    E_MachineState.ST_RUNNING:
        xRun := TRUE;
        rSpeedRef := rSetpoint;

    E_MachineState.ST_STOPPING:
        xRun := NOT xAtStandstill;
        rSpeedRef := 0.0;

    E_MachineState.ST_IDLE:
        xStallLatched := FALSE;
        IF xManualMode AND xJogRequest AND tJogRemaining = T#0MS THEN
            tJogRemaining := GVL_Config.tJogConveyorMax;
        END_IF;
        IF tJogRemaining > T#0MS THEN
            IF xManualMode AND xJogPermitted AND xDriveReady AND NOT xDriveFault THEN
                xRun := TRUE;
                rSpeedRef := GVL_Config.rJogConveyorSpeed;
                IF tJogRemaining > GVL_Config.tScanCycle THEN
                    tJogRemaining := tJogRemaining - GVL_Config.tScanCycle;
                ELSE
                    tJogRemaining := T#0MS;
                END_IF;
            ELSE
                tJogRemaining := T#0MS;
            END_IF;
        END_IF;
ELSE
    ; (* PRECHECK, FAULT: outputs stay at safe defaults *)
END_CASE;

xRunPrev := xRun;
rRefPrev := rSpeedRef;
END_FUNCTION_BLOCK
