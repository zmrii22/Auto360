(* =====================================================================
   AutoLine 360 - GVL_IO  (logical I/O image)
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/contracts/src/io.ts and plc/io_dictionary.csv.

   AT %I* / %Q* are CODESYS "unassigned" placeholders: no physical
   address is implied. Mapping to real terminals, voltages, sinking/sourcing,
   fusing and safety categories is NOT specified here and must be designed
   by a qualified engineer. hardwareValidated = NO for every point.

   E-stop and guard bits are STATUS FEEDBACK from a separate safety system.
   This program never implements a safety function.
   ===================================================================== *)

{attribute 'qualified_only'}
VAR_GLOBAL
    (* ---- Digital inputs ---- *)
    DI_StartPB          AT %I* : BOOL;  (* start pushbutton *)
    DI_StopPB           AT %I* : BOOL;  (* normal stop pushbutton *)
    DI_ResetPB          AT %I* : BOOL;  (* reset pushbutton *)
    DI_GuardHealthy     AT %I* : BOOL;  (* safety system status: guard closed *)
    DI_EStopHealthy     AT %I* : BOOL;  (* safety system status: E-stop healthy *)
    DI_AirHealthy       AT %I* : BOOL;  (* pressure switch above threshold *)
    DI_DriveReady       AT %I* : BOOL;  (* VFD ready *)
    DI_DriveFault       AT %I* : BOOL;  (* VFD fault *)
    DI_PE_Entry         AT %I* : BOOL;  (* entry photoeye *)
    DI_PE_Classify      AT %I* : BOOL;  (* classifier trigger photoeye *)
    DI_ClassA           AT %I* : BOOL;  (* class bit A (vision/colour sensor) *)
    DI_ClassB           AT %I* : BOOL;  (* class bit B *)
    DI_PE_ExitA         AT %I* : BOOL;  (* lane A exit photoeye *)
    DI_PE_ExitB         AT %I* : BOOL;  (* lane B exit photoeye *)
    DI_PE_Reject        AT %I* : BOOL;  (* reject exit photoeye *)
    DI_DivA_Home        AT %I* : BOOL;  (* diverter A retracted reed switch *)
    DI_DivA_Extended    AT %I* : BOOL;
    DI_DivB_Home        AT %I* : BOOL;
    DI_DivB_Extended    AT %I* : BOOL;
    DI_LaneA_Full       AT %I* : BOOL;  (* bin level switch *)
    DI_LaneB_Full       AT %I* : BOOL;

    (* ---- Analog / counter inputs ---- *)
    AI_ActualSpeed      AT %I* : REAL;  (* m/s, scaled from drive feedback *)
    AI_EncoderPulses    AT %I* : DINT;  (* belt encoder count, 1000 pulses/m *)

    (* ---- Digital outputs ---- *)
    DO_ConveyorRun      AT %Q* : BOOL;
    DO_FeederEnable     AT %Q* : BOOL;
    DO_DivA_Extend      AT %Q* : BOOL;  (* single-acting valve: FALSE = retract *)
    DO_DivB_Extend      AT %Q* : BOOL;
    DO_LampGreen        AT %Q* : BOOL;
    DO_LampAmber        AT %Q* : BOOL;
    DO_LampRed          AT %Q* : BOOL;
    DO_Buzzer           AT %Q* : BOOL;

    (* ---- Analog outputs ---- *)
    AO_SpeedRef         AT %Q* : REAL;  (* m/s reference to drive; scaling is vendor-specific *)
END_VAR
